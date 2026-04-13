import { runKnowledgeCleanup } from '@server/jobs/knowledge-cleanup';
import knowledgeRepo from '@server/repositories/knowledge';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

class KnowledgeLifecycleService {
  private cleanupTimer: NodeJS.Timeout | null = null;
  private lastCleanupAt: number = 0;

  start(): void {
    log.info('Starting knowledge lifecycle service');

    // Reseed on startup only if seed file content has changed
    knowledgeRepo.reseedIfChanged();

    // Run cleanup once on startup
    this.runCleanup();

    // Schedule periodic cleanup
    this.cleanupTimer = setInterval(() => {
      this.runCleanup();
    }, CLEANUP_INTERVAL_MS);
  }

  stop(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    log.info('Stopped knowledge lifecycle service');
  }

  /**
   * Lazy trigger: call from knowledge read/write paths.
   * Runs cleanup only if last run was > 24h ago.
   */
  triggerIfStale(): void {
    const elapsed = Date.now() - this.lastCleanupAt;
    if (elapsed > CLEANUP_INTERVAL_MS) {
      this.runCleanup();
    }
  }

  private runCleanup(): void {
    try {
      const stats = runKnowledgeCleanup();
      this.lastCleanupAt = Date.now();

      const { decayed, deprecated, purgedDeprecated, purgedDeleted, resolved } = stats;
      if (
        decayed > 0 ||
        deprecated > 0 ||
        purgedDeprecated > 0 ||
        purgedDeleted > 0 ||
        resolved > 0
      ) {
        log.info('Knowledge lifecycle cleanup completed', { ...stats });
      } else {
        log.debug('Knowledge lifecycle cleanup: nothing to do');
      }
    } catch (err) {
      log.error('Knowledge lifecycle cleanup failed', { err });
    }
  }
}

const knowledgeLifecycle = new KnowledgeLifecycleService();
export default knowledgeLifecycle;
