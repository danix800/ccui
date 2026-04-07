import knowledgeRepo from '@server/repositories/knowledge';
import { formatKnowledgeForContext } from '@server/utils/knowledge-formatter';
import { createLogger } from '@server/utils/logger';
import { resolveProjectId, getCurrentBranch } from '@server/utils/project-identity';

const log = createLogger(import.meta.url);

/**
 * Build knowledge injection block for a given project path.
 * Queries the knowledge store for relevant entries and formats them.
 *
 * Used by both:
 * - core.ts (system prompt append for Claude sessions)
 * - sessions.ts (message prepend for non-Claude providers)
 *
 * Returns the formatted block string, or empty string if no relevant entries.
 */
export function buildKnowledgeBlock(
  projectPath: string,
  agentType: 'claude' | 'codex' | 'opencode' | 'cursor' = 'claude'
): string {
  const projectId = resolveProjectId(projectPath);
  const branch = getCurrentBranch(projectPath);

  // Query across all relevant scopes
  const scopes: string[] = ['global', `project:${projectId}`];
  if (branch) {
    scopes.push(`branch:${branch}`);
  }

  const allEntries = [];
  for (const scope of scopes) {
    const entries = knowledgeRepo.query({
      scope,
      minConfidence: 0.5,
      limit: scope === 'global' ? 5 : 10,
      includeDeprecated: false,
    });
    allEntries.push(...entries);
  }

  // Deduplicate by ID
  const seen = new Set<string>();
  const uniqueEntries = allEntries.filter((e) => {
    if (seen.has(e.id)) return false;
    seen.add(e.id);
    return true;
  });

  // Sort by use_count DESC, then updated_at DESC
  uniqueEntries.sort((a, b) => {
    if (b.useCount !== a.useCount) return b.useCount - a.useCount;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  // Limit to 15 entries total
  const limited = uniqueEntries.slice(0, 15);

  if (limited.length === 0) return '';

  log.debug('Knowledge injection: found entries', {
    projectId,
    branch,
    count: limited.length,
    agentType,
  });

  return formatKnowledgeForContext(limited, agentType);
}

/**
 * Build knowledge injection to prepend to an initial message.
 * Used for non-Claude providers (codex, opencode, cursor) that don't have
 * system prompt append.
 *
 * Returns the original message with knowledge prepended, or unchanged
 * if no knowledge is available.
 */
export function buildKnowledgeInjectionForMessage(
  message: string,
  projectPath: string,
  provider: string
): string {
  try {
    const agentType = provider as 'claude' | 'codex' | 'opencode' | 'cursor';
    const knowledgeBlock = buildKnowledgeBlock(projectPath, agentType);
    if (knowledgeBlock) {
      log.info('Knowledge injection: prepended to initial message', { provider });
      return knowledgeBlock + '\n' + message;
    }
  } catch (err) {
    // Best-effort — never block session creation
    log.warn('Knowledge injection for message failed, continuing without', { err });
  }
  return message;
}
