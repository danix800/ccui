import { knowledgeDb } from '@server/database/knowledge';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface CleanupStats {
  decayed: number;
  deprecated: number;
  resolved: number;
  deleted: number;
}

export function runKnowledgeCleanup(): CleanupStats {
  const decayed = knowledgeDb.decayStaleEntries(30, 0.1, 0.1);
  const deprecated = knowledgeDb.deprecateLowConfidence(0.3, 30);
  const resolved = knowledgeDb.resolveContestedEntries(0.3, 7);
  const deleted = knowledgeDb.purgeOldDeprecated(90);

  const stats = { decayed, deprecated, resolved, deleted };

  if (decayed > 0 || deprecated > 0 || resolved > 0 || deleted > 0) {
    log.info('Knowledge cleanup completed', stats);
  }

  return stats;
}
