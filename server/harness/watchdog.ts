import { db } from '@server/database/connection';
import { harnessDb } from '@server/harness/database/harness-db';
import { createLogger } from '@server/utils/logger';

import type { HarnessSessionStatus } from '@shared/types/harness';

const log = createLogger(import.meta.url);

// Default timeout: 2 hours for active harness sessions
const DEFAULT_TIMEOUT_MS = 2 * 60 * 60 * 1000;

// Default check interval: every 5 minutes
const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;

interface WatchdogOptions {
  timeoutMs?: number;
  intervalMs?: number;
}

interface RunResult {
  changes: number;
}

/**
 * Harness Session Watchdog
 *
 * Periodically checks for active harness sessions that have exceeded the timeout
 * threshold and marks them as timed_out. Records a session_timeout event.
 */
export class HarnessWatchdog {
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly timeoutMs: number;
  private readonly intervalMs: number;

  constructor(options: WatchdogOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  }

  start(): void {
    if (this.timer) {
      log.warn('watchdog already running');
      return;
    }

    log.info('harness watchdog started', {
      timeoutMs: this.timeoutMs,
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
   * Returns the number of sessions that were timed out.
   */
  check(): number {
    const cutoff = new Date(Date.now() - this.timeoutMs).toISOString();

    try {
      // Find active sessions older than the timeout threshold
      const timedOutRows = db
        .prepare(
          `SELECT session_id, feature_list_id FROM harness_sessions
           WHERE status = 'active' AND deleted_at IS NULL AND created_at < ?`
        )
        .all(cutoff) as Array<{
        session_id: string;
        feature_list_id: string | null;
      }>;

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
          log.info('session timed out', { sessionId: row.session_id });

          // Record session_timeout event
          if (row.feature_list_id) {
            try {
              harnessDb.createEvent({
                featureListId: row.feature_list_id,
                eventType: 'session_timeout',
                sessionId: row.session_id,
                payload: { timedOutAt: new Date().toISOString() },
              });
            } catch (err) {
              log.warn('failed to record session_timeout event', {
                sessionId: row.session_id,
                err,
              });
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
