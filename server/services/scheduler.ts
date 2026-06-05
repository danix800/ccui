// server/services/scheduler.ts
import {
  cleanupOrphanedRuns,
  countConsecutiveFailures,
  createJobRun,
  deleteOldRuns,
  getDueJobs,
  getJob,
  hasRunningRun,
  incrementRunCount,
  setJobStatus,
  setTargetSessionId,
  updateJobRun,
  updateNextFireTime,
} from '@server/database/scheduler';
import { getNextFireTime } from '@server/utils/cron';
import { createLogger } from '@server/utils/logger';

import type { ScheduledJob } from '@server/database/scheduler';

const log = createLogger(import.meta.url);

const TICK_INTERVAL_MS = 60_000; // 60 seconds
const FAILURE_THRESHOLD = 3;

/** Fire a job by creating a new session via the internal REST API. */
async function createSession(job: ScheduledJob, port: number): Promise<string> {
  const resp = await fetch(`http://localhost:${port}/api/internal/sessions/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      projectPath: job.project_path,
      message: job.prompt,
      model: job.model,
      provider: 'claude',
      permissionPolicy: { mode: job.permission_mode },
    }),
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Session create failed (${resp.status}): ${text}`);
  }
  const data = (await resp.json()) as { requestId?: string; appSessionId?: string };

  // Poll for session ID (same pattern as MCP session_tools.py)
  if (data.requestId) {
    const deadline = Date.now() + 30_000; // 30s timeout
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2000));
      const pollResp = await fetch(
        `http://localhost:${port}/api/internal/sessions/request/${data.requestId}`
      );
      if (pollResp.ok) {
        const pollData = (await pollResp.json()) as { sessionId?: string; status?: string };
        if (pollData.sessionId) {
          return pollData.sessionId;
        }
      }
    }
  }

  return data.appSessionId ?? 'unknown';
}

/** Fire a job by sending a message to an existing session. */
async function sendMessage(job: ScheduledJob, sessionId: string, port: number): Promise<void> {
  const resp = await fetch(`http://localhost:${port}/api/internal/sessions/${sessionId}/message`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      projectPath: job.project_path,
      message: job.prompt,
    }),
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Send message failed (${resp.status}): ${text}`);
  }
}

class SchedulerService {
  private tickInterval: ReturnType<typeof setInterval> | null = null;
  private isTicking = false;
  private port = 3001;
  private lastCleanupAt = 0;
  private readonly CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours
  private readonly RETENTION_DAYS = parseInt(process.env.SCHEDULER_RETENTION_DAYS || '30', 10);

  start(port: number): void {
    if (process.env.NODE_ENV === 'test') {
      log.info('scheduler disabled in test mode');
      return;
    }

    this.port = port;

    // Cleanup orphaned runs from previous server lifecycle
    cleanupOrphanedRuns();

    log.info('scheduler service started', { tickIntervalMs: TICK_INTERVAL_MS });

    // Initial tick after short delay (let server fully start)
    setTimeout(() => this.tick(), 5000);

    this.tickInterval = setInterval(() => this.tick(), TICK_INTERVAL_MS);
  }

  stop(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
      log.info('scheduler service stopped');
    }
  }

  /** Immediately execute a job, bypassing the tick loop and status filter.
   *  Used by the manual trigger endpoint so paused jobs can be triggered. */
  async triggerJob(jobId: string): Promise<void> {
    const job = getJob(jobId);
    if (!job) throw new Error('Job not found');
    if (job.status === 'completed') throw new Error('Cannot trigger a completed job');
    await this.processJob(job, new Date());
  }

  private async tick(): Promise<void> {
    if (this.isTicking) {
      log.debug('scheduler tick skipped: previous tick still running');
      return;
    }

    this.isTicking = true;
    try {
      const now = new Date();
      const dueJobs = getDueJobs(now);

      if (dueJobs.length > 0) {
        log.info('scheduler tick: found due jobs', { count: dueJobs.length });
      }

      for (const job of dueJobs) {
        await this.processJob(job, now);
      }

      // Low-frequency cleanup: once every 24 hours
      if (Date.now() - this.lastCleanupAt > this.CLEANUP_INTERVAL_MS) {
        this.cleanupOldRuns();
        this.lastCleanupAt = Date.now();
      }
    } catch (err) {
      log.error('scheduler tick failed', { err });
    } finally {
      this.isTicking = false;
    }
  }

  private async processJob(job: ScheduledJob, now: Date): Promise<void> {
    // Check expiry
    if (job.expires_at && new Date(job.expires_at) <= now) {
      log.info('job expired', { id: job.id, name: job.name });
      setJobStatus(job.id, 'completed');
      return;
    }

    // Check max runs
    if (job.max_runs !== null && job.run_count >= job.max_runs) {
      log.info('job reached max runs', { id: job.id, name: job.name, maxRuns: job.max_runs });
      setJobStatus(job.id, 'completed');
      return;
    }

    // Check skip_if_running
    if (job.skip_if_running && hasRunningRun(job.id)) {
      log.info('job skipped: previous run still running', { id: job.id, name: job.name });
      createJobRun(job.id, 'skipped');
      // Still advance next_fire_time so we don't re-trigger every tick
      this.advanceNextFireTime(job, now);
      return;
    }

    // Create run record
    const runId = createJobRun(job.id, 'running');

    // For cron jobs: advance next_fire_time immediately (avoid re-trigger),
    // but defer run_count increment to after fireJob completes.
    if (job.schedule_type === 'cron') {
      this.advanceNextFireTime(job, now);
    }

    // Fire and handle post-execution state transitions
    this.fireJob(job, runId)
      .then(() => {
        incrementRunCount(job.id);
        if (
          job.schedule_type === 'one_shot' ||
          (job.max_runs !== null && job.run_count + 1 >= job.max_runs)
        ) {
          setJobStatus(job.id, 'completed');
        }
      })
      .catch((err) => {
        log.error('fireJob failed', { jobId: job.id, err });
        // one_shot stays active so it can be retried on next trigger
      });
  }

  private async fireJob(job: ScheduledJob, runId: string): Promise<void> {
    try {
      let sessionId: string | undefined;

      switch (job.execution_mode) {
        case 'new_session': {
          sessionId = await createSession(job, this.port);
          break;
        }
        case 'sticky_session': {
          if (job.target_session_id) {
            // Try sending to existing session
            try {
              await sendMessage(job, job.target_session_id, this.port);
              sessionId = job.target_session_id;
            } catch {
              // Session not available, create new one
              log.info('sticky session unavailable, creating new', {
                jobId: job.id,
                oldSessionId: job.target_session_id,
              });
              sessionId = await createSession(job, this.port);
              setTargetSessionId(job.id, sessionId);
            }
          } else {
            // First time: create session and remember it
            sessionId = await createSession(job, this.port);
            setTargetSessionId(job.id, sessionId);
          }
          break;
        }
        case 'target_session': {
          if (!job.target_session_id) {
            throw new Error('target_session mode requires target_session_id');
          }
          await sendMessage(job, job.target_session_id, this.port);
          sessionId = job.target_session_id;
          break;
        }
      }

      updateJobRun(runId, 'completed', sessionId);
      log.info('job fired successfully', { jobId: job.id, name: job.name, sessionId });
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      updateJobRun(runId, 'failed', undefined, errorMsg);
      log.error('job fire failed', { jobId: job.id, name: job.name, error: errorMsg });

      // Auto-pause after N consecutive failures. Wrap in inner try/catch so the
      // pause-bookkeeping path can never mask the original error from callers.
      try {
        const failures = countConsecutiveFailures(job.id);
        if (failures >= FAILURE_THRESHOLD) {
          setJobStatus(job.id, 'paused', 'consecutive_failures');
          log.warn('job auto-paused after consecutive failures', {
            jobId: job.id,
            name: job.name,
            failures,
            threshold: FAILURE_THRESHOLD,
          });
        }
      } catch (pauseErr) {
        log.error('failed to apply auto-pause after consecutive failures', {
          jobId: job.id,
          name: job.name,
          error: pauseErr instanceof Error ? pauseErr.message : String(pauseErr),
        });
      }

      throw err;
    }
  }

  private cleanupOldRuns(): void {
    try {
      const deleted = deleteOldRuns(this.RETENTION_DAYS);
      if (deleted > 0) {
        log.info('cleaned up old job runs', { deleted, retentionDays: this.RETENTION_DAYS });
      }
    } catch (err) {
      log.error('failed to cleanup old job runs', { err });
    }
  }

  private advanceNextFireTime(job: ScheduledJob, now: Date): void {
    if (!job.cron_expr) return;

    // Always compute from `now` to avoid catch-up loops after downtime
    const next = getNextFireTime(job.cron_expr, now);
    if (next) {
      updateNextFireTime(job.id, next.toISOString());
    } else {
      log.warn('could not compute next fire time, marking job completed', {
        jobId: job.id,
        cronExpr: job.cron_expr,
      });
      setJobStatus(job.id, 'completed');
    }
  }
}

const scheduler = new SchedulerService();
export default scheduler;
