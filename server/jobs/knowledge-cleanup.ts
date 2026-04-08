import { getSession } from '@server/claude-sdk/session-management';
import { getLastAssistantMessage } from '@server/claude-sdk/suggestion';
import { knowledgeDb } from '@server/database/knowledge';
import knowledgeRepo from '@server/repositories/knowledge';
import { createLogger } from '@server/utils/logger';
import { resolveProjectId, getCurrentBranch } from '@server/utils/project-identity';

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

/**
 * Auto-extract knowledge from a completed session.
 * Uses session summary if available, falls back to last assistant message.
 * Gated by KNOWLEDGE_AUTO_EXTRACT env var.
 */
export function autoExtractSessionKnowledge(sessionId: string, projectPath?: string): void {
  if (process.env.KNOWLEDGE_AUTO_EXTRACT === 'false') return;

  try {
    if (knowledgeRepo.hasEntriesForSession(sessionId)) {
      log.debug('Auto-extract: skipped, session already has entries', { sessionId });
      return;
    }

    const session = getSession(sessionId);
    const content = session?.summary || getLastAssistantMessage(sessionId);
    if (!content) {
      log.debug('Auto-extract: skipped, no summary or assistant message', { sessionId });
      return;
    }

    const cwd = projectPath || session?.projectPath;
    const scope = cwd ? `project:${resolveProjectId(cwd)}` : 'global';
    const branch = cwd ? getCurrentBranch(cwd) : null;

    knowledgeRepo.save(content, 'fact', {
      scope: scope as 'global' | `project:${string}` | `branch:${string}`,
      projectId: cwd ? resolveProjectId(cwd) : null,
      branch,
      confidence: 0.5,
      sourceType: 'extraction',
      sourceId: sessionId,
      tags: ['auto-extracted', 'session-completion'],
    });
    log.info('Auto-extract: saved knowledge from session completion', { sessionId, scope });
  } catch (err) {
    log.warn('Auto-extract: failed, continuing', { err, sessionId });
  }
}
