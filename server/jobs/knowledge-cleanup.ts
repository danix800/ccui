import { knowledgeDb } from '@server/database/knowledge';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface CleanupStats {
  decayed: number;
  deprecated: number;
  resolved: number;
  purgedDeprecated: number;
  purgedDeleted: number;
}

export function runKnowledgeCleanup(): CleanupStats {
  const decayed = knowledgeDb.decayStaleEntries(14, 0.01, 0.1);
  const deprecated = knowledgeDb.deprecateLowConfidence(0.3, 14);
  const resolved = knowledgeDb.resolveContestedEntries(0.3, 7);
  const { deprecated: purgedDeprecated, deleted: purgedDeleted } = knowledgeDb.purgeOldEntries(
    90,
    30
  );

  const stats = { decayed, deprecated, resolved, purgedDeprecated, purgedDeleted };

  if (decayed > 0 || deprecated > 0 || resolved > 0 || purgedDeprecated > 0 || purgedDeleted > 0) {
    log.info('Knowledge cleanup completed', stats);
  }

  return stats;
}
