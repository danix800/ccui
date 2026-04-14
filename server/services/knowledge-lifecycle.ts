import { knowledgeDb, type KnowledgeDb } from '@server/database/knowledge';
import { runKnowledgeCleanup } from '@server/jobs/knowledge-cleanup';
import knowledgeRepo from '@server/repositories/knowledge';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

// Type assertion to help TypeScript with the large knowledgeDb object
const knowledgeDbTyped = knowledgeDb as unknown as KnowledgeDb;

const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours
const LAST_CLEANUP_KEY = 'last_cleanup_at';

interface CleanupStatus {
  lastRunAt: number | null;
  lastRunResult: 'success' | 'error' | null;
  lastRunStats: {
    decayed: number;
    deprecated: number;
    purgedDeprecated: number;
    purgedDeleted: number;
    resolved: number;
  } | null;
  lastRunDurationMs: number | null;
  nextRunAt: number;
  isRunning: boolean;
}

/** Milliseconds from now until next local midnight (00:00). */
function msUntilMidnight(): number {
  const now = new Date();
  const midnight = new Date(now);
  midnight.setDate(midnight.getDate() + 1);
  midnight.setHours(0, 0, 0, 0);
  return midnight.getTime() - now.getTime();
}

class KnowledgeLifecycleService {
  private midnightTimer: NodeJS.Timeout | null = null;

  private status: CleanupStatus = {
    lastRunAt: null,
    lastRunResult: null,
    lastRunStats: null,
    lastRunDurationMs: null,
    nextRunAt: Date.now() + msUntilMidnight(),
    isRunning: false,
  };

  start(): void {
    log.info('Starting knowledge lifecycle service');

    // Reseed on startup only if seed file content has changed
    knowledgeRepo.reseedIfChanged();

    // Run cleanup on startup only if stale (>24h since last run, persisted)
    this.triggerIfStale();

    // Schedule cleanup at next midnight, then repeat daily
    this.scheduleMidnight();
  }

  stop(): void {
    if (this.midnightTimer) {
      clearTimeout(this.midnightTimer);
      this.midnightTimer = null;
    }
    log.info('Stopped knowledge lifecycle service');
  }

  /**
   * Lazy trigger: call from knowledge read/write paths.
   * Runs cleanup only if last run was > 24h ago (persisted in DB).
   */
  triggerIfStale(): void {
    const lastRun = knowledgeDb.getConfig(LAST_CLEANUP_KEY);
    const lastRunAt = lastRun?.value ?? 0;
    const elapsed = Date.now() - lastRunAt;
    if (elapsed > CLEANUP_INTERVAL_MS) {
      this.runCleanup();
    }
  }

  /** Schedule a cleanup at the next local midnight, then chain the next day. */
  private scheduleMidnight(): void {
    const delay = msUntilMidnight();
    this.status.nextRunAt = Date.now() + delay;

    log.debug('Knowledge lifecycle: scheduled next cleanup', {
      delayMs: delay,
      delayHours: +(delay / 3600000).toFixed(1),
      nextRunAt: new Date(this.status.nextRunAt).toISOString(),
    });

    this.midnightTimer = setTimeout(() => {
      this.triggerIfStale();
      this.scheduleMidnight(); // chain next midnight
    }, delay);

    // Allow the process to exit even if this timer is pending
    this.midnightTimer.unref();
  }

  private runCleanup(): void {
    const startTime = Date.now();
    this.status.isRunning = true;

    try {
      const stats = runKnowledgeCleanup();
      knowledgeDbTyped.setConfig(LAST_CLEANUP_KEY, Date.now(), 'auto');

      // Take metrics snapshot for trend observability
      knowledgeDbTyped.takeMetricsSnapshot();

      this.status.lastRunAt = Date.now();
      this.status.lastRunResult = 'success';
      this.status.lastRunStats = stats;
      this.status.lastRunDurationMs = Date.now() - startTime;

      const { decayed, deprecated, purgedDeprecated, purgedDeleted, resolved } = stats;
      if (
        decayed > 0 ||
        deprecated > 0 ||
        purgedDeprecated > 0 ||
        purgedDeleted > 0 ||
        resolved > 0
      ) {
        log.info('Knowledge lifecycle cleanup completed', {
          ...stats,
          durationMs: this.status.lastRunDurationMs,
        });
      } else {
        log.debug('Knowledge lifecycle cleanup: nothing to do');
      }
    } catch (err) {
      this.status.lastRunResult = 'error';
      this.status.lastRunDurationMs = Date.now() - startTime;
      log.error('Knowledge lifecycle cleanup failed', { err });
    } finally {
      this.status.isRunning = false;
    }
  }

  /** Get current lifecycle status for API */
  getStatus(): CleanupStatus {
    return { ...this.status };
  }
}

const knowledgeLifecycle = new KnowledgeLifecycleService();
export default knowledgeLifecycle;
