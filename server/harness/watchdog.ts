import { db } from '@server/database/connection';
import { harnessDb } from '@server/harness/database/harness-db';
import { createLogger } from '@server/utils/logger';

import type { HarnessSessionStatus } from '@shared/types/harness';

const log = createLogger(import.meta.url);

// Default timeouts (ms) — overridable via env vars
const DEFAULT_GENERATOR_TIMEOUT_MS = 2_700_000; // 45 minutes
const DEFAULT_EVALUATOR_TIMEOUT_MS = 1_200_000; // 20 minutes
const DEFAULT_INTERVAL_MS = 120_000; // 2 minutes

interface WatchdogOptions {
  generatorTimeoutMs?: number;
  evaluatorTimeoutMs?: number;
  intervalMs?: number;
}

interface RunResult {
  changes: number;
}

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Harness Session Watchdog
 *
 * Periodically checks for active harness sessions that have exceeded the timeout
 * threshold and marks them as timed_out. Supports role-specific timeouts:
 *   - HARNESS_GENERATOR_TIMEOUT_MS (default 2700000 = 45 min)
 *   - HARNESS_EVALUATOR_TIMEOUT_MS (default 1200000 = 20 min)
 *   - HARNESS_WATCHDOG_INTERVAL_MS (default 120000 = 2 min)
 */
export class HarnessWatchdog {
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly generatorTimeoutMs: number;
  private readonly evaluatorTimeoutMs: number;
  private readonly intervalMs: number;

  constructor(options: WatchdogOptions = {}) {
    this.generatorTimeoutMs =
      options.generatorTimeoutMs ??
      envInt('HARNESS_GENERATOR_TIMEOUT_MS', DEFAULT_GENERATOR_TIMEOUT_MS);
    this.evaluatorTimeoutMs =
      options.evaluatorTimeoutMs ??
      envInt('HARNESS_EVALUATOR_TIMEOUT_MS', DEFAULT_EVALUATOR_TIMEOUT_MS);
    this.intervalMs =
      options.intervalMs ?? envInt('HARNESS_WATCHDOG_INTERVAL_MS', DEFAULT_INTERVAL_MS);
  }

  start(): void {
    if (this.timer) {
      log.warn('watchdog already running');
      return;
    }

    log.info('harness watchdog started', {
      generatorTimeoutMs: this.generatorTimeoutMs,
      evaluatorTimeoutMs: this.evaluatorTimeoutMs,
      intervalMs: this.intervalMs,
    });

    // Run immediately on start, then on interval
    this.check();
    this.timer = setInterval(() => this.check(), this.intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      log.info('harness watchdog stopped');
    }
  }

  /**
   * Check for timed-out active sessions and transition them to timed_out status.
   * Uses role-specific timeouts: generators get more time than evaluators.
   * Returns the number of sessions that were timed out.
   */
  check(): number {
    const now = Date.now();
    // SQLite CURRENT_TIMESTAMP stores "YYYY-MM-DD HH:MM:SS" (no T, no Z).
    // toISOString() returns "YYYY-MM-DDTHH:MM:SS.sssZ" — the 'T' vs space
    // mismatch makes string comparison always true (space < 'T'), instantly
    // timing out every active session. Format cutoffs to match SQLite.
    const toSqliteUtc = (ms: number) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
    const generatorCutoff = toSqliteUtc(now - this.generatorTimeoutMs);
    const evaluatorCutoff = toSqliteUtc(now - this.evaluatorTimeoutMs);

    try {
      log.debug('watchdog check', { generatorCutoff, evaluatorCutoff });

      // Find active sessions that have exceeded their role-specific timeout
      const timedOutRows = db
        .prepare(
          `SELECT session_id, feature_list_id, role, created_at FROM harness_sessions
           WHERE status = 'active' AND deleted_at IS NULL
             AND (
               (role = 'generator' AND created_at < ?)
               OR (role = 'evaluator' AND created_at < ?)
               OR (role NOT IN ('generator', 'evaluator') AND created_at < ?)
             )`
        )
        .all(generatorCutoff, evaluatorCutoff, generatorCutoff) as Array<{
        session_id: string;
        feature_list_id: string | null;
        role: string;
        created_at: string;
      }>;

      if (timedOutRows.length > 0) {
        log.info('watchdog matched sessions for timeout', {
          rows: timedOutRows.map((r) => ({
            id: r.session_id.slice(0, 12),
            role: r.role,
            createdAt: r.created_at,
            cutoff: r.role === 'evaluator' ? evaluatorCutoff : generatorCutoff,
          })),
        });
      }

      if (timedOutRows.length === 0) return 0;

      log.info('watchdog found timed-out sessions', { count: timedOutRows.length });

      let transitioned = 0;
      for (const row of timedOutRows) {
        // Update status to timed_out
        const result = db
          .prepare(
            `UPDATE harness_sessions SET status = ? WHERE session_id = ? AND status = 'active' AND deleted_at IS NULL`
          )
          .run('timed_out' satisfies HarnessSessionStatus, row.session_id) as RunResult;

        if (result.changes > 0) {
          transitioned++;
          log.info('session timed out', { sessionId: row.session_id, role: row.role });

          // Record session_timeout event
          if (row.feature_list_id) {
            try {
              harnessDb.createEvent({
                featureListId: row.feature_list_id,
                eventType: 'session_timeout',
                sessionId: row.session_id,
                payload: { timedOutAt: new Date().toISOString(), role: row.role },
              });
            } catch (err) {
              log.warn('failed to record session_timeout event', {
                sessionId: row.session_id,
                err,
              });
            }
          }

          // Cascading timeout: notify Planner with item progress
          if (row.feature_list_id && row.role === 'generator') {
            try {
              // Get completed vs incomplete items for this generator
              const itemProgress = harnessDb.getItemsBySession(row.session_id, row.feature_list_id);

              // Unlock in_progress items so they can be re-assigned
              const unlocked = harnessDb.unlockBySession(row.session_id);

              // Find Planner session to notify
              const fl = db
                .prepare('SELECT session_id FROM feature_lists WHERE id = ? AND deleted_at IS NULL')
                .get(row.feature_list_id) as { session_id: string } | undefined;

              if (fl?.session_id) {
                // Verify Planner session exists before notifying
                const plannerProject = db
                  .prepare('SELECT project_path FROM app_sessions WHERE id = ?')
                  .get(fl.session_id) as { project_path: string } | undefined;

                if (plannerProject?.project_path) {
                  // Send structured timeout notification to Planner via internal API
                  const notification = JSON.stringify({
                    type: 'generator_timeout',
                    sessionId: row.session_id,
                    featureListId: row.feature_list_id,
                    completedItems: itemProgress.completed,
                    incompleteItems: itemProgress.incomplete,
                    unlockedCount: unlocked,
                    recommendation:
                      itemProgress.incomplete.length > 0
                        ? `Re-dispatch Generator with only incomplete items: ${itemProgress.incomplete.join(', ')}`
                        : 'All assigned items were completed before timeout. Proceed to Evaluator.',
                  });

                  log.info('sending timeout notification to planner', {
                    plannerSession: fl.session_id,
                    completedItems: itemProgress.completed.length,
                    incompleteItems: itemProgress.incomplete.length,
                    unlocked,
                  });

                  // Use internal session messaging API
                  try {
                    const port = process.env.PORT || '3456';
                    fetch(
                      `http://localhost:${port}/api/internal/sessions/${fl.session_id}/message`,
                      {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          message: `Generator session ${row.session_id.slice(0, 12)} timed out after ${Math.round(this.generatorTimeoutMs / 60000)} minutes.\n\n${notification}`,
                        }),
                      }
                    ).catch((fetchErr) => {
                      log.warn('failed to send timeout notification to planner', { err: fetchErr });
                    });
                  } catch (notifyErr) {
                    log.warn('failed to notify planner of timeout', { notifyErr });
                  }
                }
              }
            } catch (err) {
              log.warn('cascading timeout notification failed', { sessionId: row.session_id, err });
            }
          }
        }
      }

      if (transitioned > 0) {
        log.info('watchdog transitioned sessions to timed_out', { count: transitioned });
      }

      return transitioned;
    } catch (err) {
      log.error('watchdog check failed', { err });
      return 0;
    }
  }
}
