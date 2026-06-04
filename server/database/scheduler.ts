// server/database/scheduler.ts
import crypto from 'crypto';

import { db } from '@server/database/connection';
import { emitEvent } from '@server/services/event-bus';
import { cronToHuman, getNextFireTime, validateCronExpression } from '@server/utils/cron';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

// ── Types ──────────────────────────────────────────────────────────────

export type ScheduleType = 'cron' | 'one_shot';
export type ExecutionMode = 'new_session' | 'sticky_session' | 'target_session';
export type JobStatus = 'active' | 'paused' | 'completed';
export type PausedReason = 'manual' | 'consecutive_failures';
export type RunStatus = 'running' | 'completed' | 'failed' | 'skipped';

export interface ScheduledJob {
  id: string;
  name: string;
  project_path: string;
  prompt: string;
  schedule_type: ScheduleType;
  cron_expr: string | null;
  next_fire_time: string;
  execution_mode: ExecutionMode;
  target_session_id: string | null;
  model: string;
  permission_mode: string;
  status: JobStatus;
  paused_reason: PausedReason | null;
  last_resumed_at: string;
  skip_if_running: number;
  expires_at: string | null;
  max_runs: number | null;
  run_count: number;
  created_at: string;
  updated_at: string;
}

export interface JobRun {
  id: string;
  job_id: string;
  fired_at: string;
  status: RunStatus;
  session_id: string | null;
  error: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface ScheduledJobWithHuman extends ScheduledJob {
  cron_human: string | null;
  last_run_status: RunStatus | null;
  last_run_at: string | null;
  last_run_error: string | null;
}

type JobRowWithRuntime = ScheduledJob & {
  last_run_status: RunStatus | null;
  last_run_at: string | null;
  last_run_error: string | null;
};

const SELECT_JOB_WITH_RUNTIME = `
  SELECT
    j.*,
    (SELECT status   FROM job_runs WHERE job_id = j.id ORDER BY fired_at DESC, rowid DESC LIMIT 1) AS last_run_status,
    (SELECT fired_at FROM job_runs WHERE job_id = j.id ORDER BY fired_at DESC, rowid DESC LIMIT 1) AS last_run_at,
    (SELECT error    FROM job_runs WHERE job_id = j.id ORDER BY fired_at DESC, rowid DESC LIMIT 1) AS last_run_error
  FROM scheduled_jobs j
`;

function enrichJob(row: JobRowWithRuntime): ScheduledJobWithHuman {
  return {
    ...row,
    cron_human: row.cron_expr ? cronToHuman(row.cron_expr) : null,
  };
}

export interface CreateJobParams {
  name: string;
  project_path: string;
  prompt: string;
  schedule_type: ScheduleType;
  cron_expr?: string;
  fire_at?: string;
  execution_mode?: ExecutionMode;
  target_session_id?: string;
  model?: string;
  permission_mode?: string;
  skip_if_running?: boolean;
  expires_at?: string;
  max_runs?: number;
}

// ── Job CRUD ───────────────────────────────────────────────────────────

export function createJob(params: CreateJobParams): ScheduledJob {
  const id = crypto.randomUUID();
  let nextFireTime: string;

  if (params.schedule_type === 'cron') {
    if (!params.cron_expr) {
      throw new Error('cron_expr is required for cron schedule type');
    }
    const validationError = validateCronExpression(params.cron_expr);
    if (validationError) {
      throw new Error(`Invalid cron expression: ${validationError}`);
    }
    const next = getNextFireTime(params.cron_expr);
    if (!next) {
      throw new Error('Could not calculate next fire time from cron expression');
    }
    nextFireTime = next.toISOString();
  } else {
    if (!params.fire_at) {
      throw new Error('fire_at is required for one_shot schedule type');
    }
    const fireDate = new Date(params.fire_at);
    if (isNaN(fireDate.getTime())) {
      throw new Error(`Invalid fire_at date: ${params.fire_at}`);
    }
    if (fireDate <= new Date()) {
      throw new Error('fire_at must be in the future');
    }
    nextFireTime = fireDate.toISOString();
  }

  // Validate target_session_id when in target_session mode (D5 from spec)
  if (params.execution_mode === 'target_session') {
    if (!params.target_session_id) {
      throw new Error('target_session_id is required for target_session execution mode');
    }
    const exists = db
      .prepare('SELECT 1 FROM app_sessions WHERE app_session_id = ? AND project_path = ?')
      .get(params.target_session_id, params.project_path);
    if (!exists) {
      throw new Error(
        `target_session '${params.target_session_id}' not found in project '${params.project_path}'`
      );
    }
  }

  db.prepare(
    `INSERT INTO scheduled_jobs
      (id, name, project_path, prompt, schedule_type, cron_expr, next_fire_time,
       execution_mode, target_session_id, model, permission_mode,
       skip_if_running, expires_at, max_runs)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.name,
    params.project_path,
    params.prompt,
    params.schedule_type,
    params.cron_expr ?? null,
    nextFireTime,
    params.execution_mode ?? 'new_session',
    params.target_session_id ?? null,
    params.model ?? 'claude-sonnet-4-6',
    params.permission_mode ?? 'auto_safe',
    params.skip_if_running !== false ? 1 : 0,
    params.expires_at ?? null,
    params.max_runs ?? null
  );

  log.info('created scheduled job', { id, name: params.name, schedule_type: params.schedule_type });
  return getJob(id)!;
}

export function getJob(id: string): ScheduledJobWithHuman | null {
  const row = db.prepare(`${SELECT_JOB_WITH_RUNTIME} WHERE j.id = ?`).get(id) as
    | JobRowWithRuntime
    | undefined;
  return row ? enrichJob(row) : null;
}

export function listJobs(projectPath?: string): ScheduledJobWithHuman[] {
  const rows = projectPath
    ? (db
        .prepare(`${SELECT_JOB_WITH_RUNTIME} WHERE j.project_path = ? ORDER BY j.created_at DESC`)
        .all(projectPath) as JobRowWithRuntime[])
    : (db
        .prepare(`${SELECT_JOB_WITH_RUNTIME} ORDER BY j.created_at DESC`)
        .all() as JobRowWithRuntime[]);
  return rows.map(enrichJob);
}

export interface UpdateJobParams {
  name?: string;
  prompt?: string;
  cron_expr?: string;
  execution_mode?: ExecutionMode;
  target_session_id?: string;
  model?: string;
  permission_mode?: string;
  skip_if_running?: boolean;
  expires_at?: string | null;
  max_runs?: number | null;
}

export function updateJob(id: string, params: UpdateJobParams): ScheduledJob | null {
  const job = getJob(id);
  if (!job) return null;

  // Resolve the effective execution_mode + target_session_id after this update
  const effectiveMode = params.execution_mode ?? job.execution_mode;
  const targetIdChanged =
    params.target_session_id !== undefined && params.target_session_id !== job.target_session_id;
  const modeChangedToTarget =
    params.execution_mode === 'target_session' && job.execution_mode !== 'target_session';

  if (effectiveMode === 'target_session' && (targetIdChanged || modeChangedToTarget)) {
    const effectiveId = params.target_session_id ?? job.target_session_id;
    if (!effectiveId) {
      throw new Error('target_session_id is required for target_session execution mode');
    }
    const exists = db
      .prepare('SELECT 1 FROM app_sessions WHERE app_session_id = ? AND project_path = ?')
      .get(effectiveId, job.project_path);
    if (!exists) {
      throw new Error(`target_session '${effectiveId}' not found in project '${job.project_path}'`);
    }
  }

  const sets: string[] = [];
  const values: unknown[] = [];

  if (params.name !== undefined) {
    sets.push('name = ?');
    values.push(params.name);
  }
  if (params.prompt !== undefined) {
    sets.push('prompt = ?');
    values.push(params.prompt);
  }
  if (params.execution_mode !== undefined) {
    sets.push('execution_mode = ?');
    values.push(params.execution_mode);
  }
  if (params.target_session_id !== undefined) {
    sets.push('target_session_id = ?');
    values.push(params.target_session_id);
  }
  if (params.model !== undefined) {
    sets.push('model = ?');
    values.push(params.model);
  }
  if (params.permission_mode !== undefined) {
    sets.push('permission_mode = ?');
    values.push(params.permission_mode);
  }
  if (params.skip_if_running !== undefined) {
    sets.push('skip_if_running = ?');
    values.push(params.skip_if_running ? 1 : 0);
  }
  if (params.expires_at !== undefined) {
    sets.push('expires_at = ?');
    values.push(params.expires_at);
  }
  if (params.max_runs !== undefined) {
    sets.push('max_runs = ?');
    values.push(params.max_runs);
  }

  if (params.cron_expr !== undefined && job.schedule_type === 'cron') {
    const validationError = validateCronExpression(params.cron_expr);
    if (validationError) {
      throw new Error(`Invalid cron expression: ${validationError}`);
    }
    sets.push('cron_expr = ?');
    values.push(params.cron_expr);
    // Recalculate next fire time
    const next = getNextFireTime(params.cron_expr);
    if (next) {
      sets.push('next_fire_time = ?');
      values.push(next.toISOString());
    }
  }

  if (sets.length === 0) return job;

  sets.push("updated_at = datetime('now')");
  values.push(id);

  db.prepare(`UPDATE scheduled_jobs SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  log.info('updated scheduled job', { id, fields: Object.keys(params) });
  return getJob(id);
}

export function deleteJob(id: string): boolean {
  // CASCADE deletes job_runs
  const result = db.prepare('DELETE FROM scheduled_jobs WHERE id = ?').run(id) as {
    changes: number;
  };
  if (result.changes > 0) {
    log.info('deleted scheduled job', { id });
  }
  return result.changes > 0;
}

export function setJobStatus(
  id: string,
  status: JobStatus,
  reason: PausedReason | null = null
): void {
  if (status === 'paused' && !reason) {
    throw new Error(
      `setJobStatus to 'paused' requires a reason ('manual' or 'consecutive_failures')`
    );
  }
  if (status !== 'paused' && reason) {
    throw new Error(`setJobStatus to '${status}' reason must be null, got '${reason}'`);
  }

  // Transitioning to active refreshes last_resumed_at so failure counter resets.
  if (status === 'active') {
    db.prepare(
      `UPDATE scheduled_jobs
       SET status = ?, paused_reason = NULL,
           last_resumed_at = datetime('now'),
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(status, id);
  } else if (status === 'paused') {
    db.prepare(
      `UPDATE scheduled_jobs
       SET status = ?, paused_reason = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(status, reason, id);
  } else {
    // completed
    db.prepare(
      `UPDATE scheduled_jobs
       SET status = ?, paused_reason = NULL, updated_at = datetime('now')
       WHERE id = ?`
    ).run(status, id);
  }
}

export function updateNextFireTime(id: string, nextFireTime: string): void {
  db.prepare(
    "UPDATE scheduled_jobs SET next_fire_time = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(nextFireTime, id);
}

export function incrementRunCount(id: string): void {
  db.prepare(
    "UPDATE scheduled_jobs SET run_count = run_count + 1, updated_at = datetime('now') WHERE id = ?"
  ).run(id);
}

export function setTargetSessionId(id: string, sessionId: string): void {
  db.prepare(
    "UPDATE scheduled_jobs SET target_session_id = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(sessionId, id);
}

// ── Due Jobs Query ─────────────────────────────────────────────────────

export function getDueJobs(now: Date): ScheduledJob[] {
  return db
    .prepare(
      `SELECT * FROM scheduled_jobs
       WHERE status = 'active' AND next_fire_time <= ?`
    )
    .all(now.toISOString()) as ScheduledJob[];
}

// ── Job Runs ───────────────────────────────────────────────────────────

export function createJobRun(jobId: string, status: RunStatus): string {
  const id = crypto.randomUUID();
  const firedAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO job_runs (id, job_id, fired_at, status)
     VALUES (?, ?, datetime('now'), ?)`
  ).run(id, jobId, status);

  // S3 Event Bus mirror — must never break the source write.
  try {
    // 'running' → job_started, 'skipped' → job_skipped. 'completed'/'failed'
    // are only set via updateJobRun, but if someone ever inserts a terminal
    // status here, map it consistently below.
    const evtType =
      status === 'running'
        ? 'job_started'
        : status === 'skipped'
          ? 'job_skipped'
          : status === 'completed'
            ? 'job_completed'
            : 'job_failed';
    const job = db.prepare('SELECT project_path FROM scheduled_jobs WHERE id = ?').get(jobId) as
      | { project_path: string | null }
      | undefined;
    emitEvent({
      source: 'scheduler',
      event_type: evtType,
      session_id: null,
      project_path: job?.project_path ?? null,
      source_pk: id,
      payload: { job_id: jobId, status, fired_at: firedAt },
    });
  } catch (err) {
    log.warn('event-bus emit failed for createJobRun (continuing)', { err, jobId, status });
  }
  return id;
}

export function updateJobRun(
  runId: string,
  status: RunStatus,
  sessionId?: string,
  error?: string
): void {
  const isTerminal = status === 'completed' || status === 'failed';
  const completedAt = isTerminal ? new Date().toISOString() : null;
  db.prepare(
    `UPDATE job_runs
     SET status = ?, session_id = ?, error = ?, completed_at = ?
     WHERE id = ?`
  ).run(status, sessionId ?? null, error ?? null, completedAt, runId);

  // S3 Event Bus mirror — only fire on terminal transitions; 'running' →
  // 'running' is a no-op visible to subscribers (no new event).
  if (!isTerminal) return;
  try {
    const job = db
      .prepare(
        `SELECT j.project_path FROM job_runs r
         JOIN scheduled_jobs j ON j.id = r.job_id
         WHERE r.id = ?`
      )
      .get(runId) as { project_path: string | null } | undefined;
    const jobIdRow = db.prepare('SELECT job_id FROM job_runs WHERE id = ?').get(runId) as
      | { job_id: string }
      | undefined;
    emitEvent({
      source: 'scheduler',
      event_type: status === 'completed' ? 'job_completed' : 'job_failed',
      session_id: sessionId ?? null,
      project_path: job?.project_path ?? null,
      source_pk: runId,
      payload: {
        job_id: jobIdRow?.job_id ?? null,
        status,
        error: error ?? null,
        completed_at: completedAt,
      },
    });
  } catch (err) {
    log.warn('event-bus emit failed for updateJobRun (continuing)', { err, runId, status });
  }
}

export function getJobRuns(jobId: string, limit = 20, offset = 0): JobRun[] {
  return db
    .prepare(
      `SELECT * FROM job_runs
       WHERE job_id = ?
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`
    )
    .all(jobId, limit, offset) as JobRun[];
}

/**
 * Count the number of failed runs since the most recent reset point.
 * Reset points: last successful (completed) run, or last_resumed_at.
 * 'skipped' runs are neutral — they neither count nor reset.
 */
export function countConsecutiveFailures(jobId: string): number {
  const job = db.prepare('SELECT last_resumed_at FROM scheduled_jobs WHERE id = ?').get(jobId) as
    | { last_resumed_at: string }
    | undefined;
  if (!job) return 0;

  // Pull all relevant runs since last_resumed_at, newest first.
  // Tie-break on rowid (insertion order) since fired_at has second precision.
  const rows = db
    .prepare(
      `SELECT status FROM job_runs
       WHERE job_id = ? AND fired_at >= ? AND status IN ('failed', 'completed')
       ORDER BY fired_at DESC, rowid DESC`
    )
    .all(jobId, job.last_resumed_at) as Array<{ status: 'failed' | 'completed' }>;

  let count = 0;
  for (const r of rows) {
    if (r.status === 'completed') break;
    count++;
  }
  return count;
}

export function hasRunningRun(jobId: string): boolean {
  const row = db
    .prepare(
      `SELECT COUNT(*) as count FROM job_runs
       WHERE job_id = ? AND status = 'running'`
    )
    .get(jobId) as { count: number };
  return row.count > 0;
}

// ── Startup Cleanup ────────────────────────────────────────────────────

export function cleanupOrphanedRuns(): number {
  const result = db
    .prepare(
      `UPDATE job_runs
       SET status = 'failed', error = 'server restarted during execution',
           completed_at = datetime('now')
       WHERE status = 'running'`
    )
    .run() as { changes: number };

  if (result.changes > 0) {
    log.warn('cleaned up orphaned running job runs on startup', { count: result.changes });
  }
  return result.changes;
}

export function deleteOldRuns(retentionDays: number): number {
  const result = db
    .prepare(
      `DELETE FROM job_runs
       WHERE completed_at IS NOT NULL
         AND completed_at < datetime('now', '-' || ? || ' days')`
    )
    .run(retentionDays);
  return (result as { changes: number }).changes;
}
