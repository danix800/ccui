import { archiveDb } from '@server/database/archive';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

const DEFAULT_RETENTION_DAYS = 365;
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

let cleanupTimer: ReturnType<typeof setInterval> | null = null;

function getRetentionDays(): number {
  const envVal = process.env.ARCHIVE_RETENTION_DAYS;
  if (envVal !== undefined) {
    const parsed = parseInt(envVal, 10);
    return isNaN(parsed) ? DEFAULT_RETENTION_DAYS : parsed;
  }
  return DEFAULT_RETENTION_DAYS;
}

function runCleanup(): void {
  const retentionDays = getRetentionDays();
  if (retentionDays <= 0) return; // 0 = permanent, skip cleanup

  try {
    const cleaned = archiveDb.cleanupExpiredArchives(retentionDays);
    if (cleaned > 0) {
      log.info(`Removed ${cleaned} expired archived sessions (retention: ${retentionDays} days)`);
    }
  } catch (err) {
    log.error('Cleanup error', { err });
  }
}

export function startArchiveCleanup(): void {
  // Run once on startup
  runCleanup();

  // Schedule daily cleanup
  cleanupTimer = setInterval(runCleanup, CLEANUP_INTERVAL_MS);
  cleanupTimer.unref(); // Don't block process exit
}

export function stopArchiveCleanup(): void {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}
