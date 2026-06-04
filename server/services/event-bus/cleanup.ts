/**
 * S3 Event Bus (Task 3.3) — periodic retention cleanup.
 *
 * Spec §8.1: delete rows from `events` whose `created_at` is older than
 *   `retentionDays`. Strict `<` semantics — rows exactly at the cutoff stay.
 *
 * The interval-driven boot wiring (spec §8.2) lives in {@link startEventCleanup}.
 * We use a plain setInterval — the codebase has no schedulerDb.upsertJob to
 * piggy-back on, and per-process cleanup is fine since the table is shared
 * across all processes via SQLite and a single nightly delete is idempotent.
 */
import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

const DAY_MS = 86_400_000;
const DEFAULT_RETENTION_DAYS = 90;
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24h

export interface CleanupResult {
  deleted: number;
}

/**
 * Delete rows from `events` older than `retentionDays`. Returns the number
 * of rows actually removed. Safe to call concurrently — SQLite serializes
 * the DELETE.
 */
export async function runEventCleanup(
  retentionDays = DEFAULT_RETENTION_DAYS
): Promise<CleanupResult> {
  const cutoff = Date.now() - retentionDays * DAY_MS;
  const result = db.prepare('DELETE FROM events WHERE created_at < ?').run(cutoff);
  const deleted = Number(result.changes);
  if (deleted > 0) {
    log.info('event-bus cleanup', { deleted, retentionDays, cutoff });
  }
  return { deleted };
}

let cleanupTimer: NodeJS.Timeout | null = null;

/**
 * Register the 24h interval. Idempotent — calling twice is a no-op (we keep
 * the first timer so the cadence stays stable). Returns the handle for
 * shutdown wiring.
 *
 * TODO: read `event_bus.retention_days` from app_config once a generic
 * config-read helper exists. For now the spec-default 90 days is hardcoded.
 */
export function startEventCleanup(retentionDays = DEFAULT_RETENTION_DAYS): NodeJS.Timeout | null {
  if (cleanupTimer) return cleanupTimer;
  // Fire once at boot so we don't have to wait 24h on first start.
  void runEventCleanup(retentionDays).catch((err) => {
    log.warn('event-bus cleanup at boot failed (non-fatal)', { err });
  });
  cleanupTimer = setInterval(() => {
    void runEventCleanup(retentionDays).catch((err) => {
      log.warn('event-bus cleanup failed (non-fatal)', { err });
    });
  }, CLEANUP_INTERVAL_MS);
  // Don't keep the event loop alive for cleanup alone.
  cleanupTimer.unref?.();
  log.info('event-bus cleanup scheduled', {
    retentionDays,
    intervalMs: CLEANUP_INTERVAL_MS,
  });
  return cleanupTimer;
}

/**
 * Stop the cleanup interval (for graceful shutdown / tests).
 */
export function stopEventCleanup(): void {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}
