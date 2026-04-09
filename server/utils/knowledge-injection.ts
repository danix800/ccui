import { tokenizeWithJieba } from '@server/database/connection';
import knowledgeRepo from '@server/repositories/knowledge';
import { containsCJK, segmentCJKText, CJK_STOPWORDS } from '@server/utils/cjk-segmentation';
import { formatKnowledgeForContext } from '@server/utils/knowledge-formatter';
import { llmSelectRelevant } from '@server/utils/knowledge-llm-select';
import { createLogger } from '@server/utils/logger';
import { resolveProjectId, getCurrentBranch } from '@server/utils/project-identity';

import type { KnowledgeEntry } from '@server/database/knowledge';

const log = createLogger(import.meta.url);

export interface KnowledgeBlockResult {
  block: string;
  injectedEntryIds: string[];
}

// Stopwords for keyword extraction — common English + generic programming terms
const STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'have',
  'has',
  'had',
  'do',
  'does',
  'did',
  'will',
  'would',
  'could',
  'should',
  'may',
  'might',
  'shall',
  'can',
  'need',
  'dare',
  'ought',
  'to',
  'of',
  'in',
  'for',
  'on',
  'with',
  'at',
  'by',
  'from',
  'as',
  'into',
  'through',
  'during',
  'before',
  'after',
  'above',
  'below',
  'between',
  'under',
  'again',
  'further',
  'then',
  'once',
  'here',
  'there',
  'when',
  'where',
  'why',
  'how',
  'all',
  'both',
  'each',
  'few',
  'more',
  'most',
  'other',
  'some',
  'such',
  'no',
  'nor',
  'not',
  'only',
  'own',
  'same',
  'so',
  'than',
  'too',
  'very',
  'just',
  'but',
  'and',
  'or',
  'if',
  'because',
  'until',
  'while',
  'this',
  'that',
  'these',
  'those',
  'it',
  'its',
  'i',
  'me',
  'my',
  'we',
  'our',
  'you',
  'your',
  'he',
  'him',
  'his',
  'she',
  'her',
  'they',
  'them',
  'their',
  'what',
  'which',
  'who',
  'whom',
  'about',
  'up',
  'out',
  'down',
  'code',
  'file',
  'function',
  'class',
  'method',
  'variable',
  'value',
  'type',
  'return',
  'import',
  'export',
  'const',
  'let',
  'var',
  'please',
  'help',
  'want',
  'make',
  'add',
  'fix',
  'update',
  'change',
  'implement',
  'create',
  'build',
  'use',
  'using',
  'new',
  'get',
  'set',
]);

/**
 * Extract search keywords from a task description.
 *
 * For text containing CJK characters:
 * - Primary: uses jieba_query() for word-level segmentation (when simple extension is loaded)
 * - Fallback: uses punctuation-based CJK segmentation
 *
 * For pure Latin text: uses existing \W+ tokenization with English stopwords.
 *
 * Returns top N keywords sorted by frequency.
 */
export function extractKeywords(text: string, maxKeywords: number = 8): string[] {
  let tokens: string[];
  let method: string;

  if (containsCJK(text)) {
    const jiebaTokens = tokenizeWithJieba(text);
    if (jiebaTokens) {
      tokens = jiebaTokens;
      method = 'jieba';
    } else {
      tokens = segmentCJKText(text);
      method = 'cjk-fallback';
    }
    // Filter both Chinese and English stopwords
    tokens = tokens.filter((t) => !CJK_STOPWORDS.has(t) && !STOPWORDS.has(t) && t.length >= 2);
  } else {
    tokens = text.toLowerCase().split(/\W+/).filter(Boolean);
    tokens = tokens.filter((w) => !STOPWORDS.has(w) && w.length >= 2);
    method = 'latin';
  }

  const freq = new Map<string, number>();
  for (const w of tokens) {
    freq.set(w, (freq.get(w) ?? 0) + 1);
  }

  const keywords = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxKeywords)
    .map(([word]) => word);

  log.debug('extractKeywords', { method, inputLen: text.length, keywords });
  return keywords;
}

/**
 * Get the total count of active (non-deprecated) entries across scopes.
 */
function getTotalActiveCount(): number {
  const stats = knowledgeRepo.stats();
  return stats.total - (stats.byStatus['deprecated'] ?? 0);
}

export interface BuildKnowledgeBlockOptions {
  /** Enable LLM-assisted selection (Layer B). Default: false. */
  useLLMSelection?: boolean;
}

/**
 * Build knowledge injection block for a given project path.
 * Queries the knowledge store for relevant entries and formats them.
 *
 * Layers:
 * - Layer A: FTS keyword matching from taskContext (zero-cost)
 * - Layer B: LLM-assisted selection from candidates (optional, async)
 * - Layer C: Behavior hints in formatted output (always on)
 *
 * Used by both:
 * - core.ts (system prompt append for Claude sessions)
 * - sessions.ts (message prepend for non-Claude providers)
 *
 * Returns the formatted block string, or empty string if no relevant entries.
 */
export async function buildKnowledgeBlock(
  projectPath: string,
  agentType: 'claude' | 'codex' | 'opencode' | 'cursor' = 'claude',
  taskContext?: string,
  options?: BuildKnowledgeBlockOptions
): Promise<KnowledgeBlockResult> {
  const projectId = resolveProjectId(projectPath);
  const branch = getCurrentBranch(projectPath);

  // Query across all relevant scopes
  const scopes: string[] = ['global', `project:${projectId}`];
  if (branch) {
    scopes.push(`branch:${branch}`);
  }

  const allEntries: KnowledgeEntry[] = [];

  // Layer A: FTS keyword matching when taskContext is available
  if (taskContext) {
    const keywords = extractKeywords(taskContext);

    if (keywords.length > 0) {
      const ftsQuery = keywords.join(' OR ');

      for (const scope of scopes) {
        const entries = knowledgeRepo.query({
          query: ftsQuery,
          scope,
          minConfidence: 0.5,
          limit: scope === 'global' ? 5 : 10,
          includeDeprecated: false,
        });
        allEntries.push(...entries);
      }

      log.debug('Knowledge injection: FTS keyword matching', {
        keywords,
        ftsHits: allEntries.length,
      });
    }
  }

  // Fallback: if FTS produced no results or no taskContext, use list mode
  if (allEntries.length === 0) {
    for (const scope of scopes) {
      const entries = knowledgeRepo.query({
        scope,
        minConfidence: 0.5,
        limit: scope === 'global' ? 5 : 10,
        includeDeprecated: false,
      });
      allEntries.push(...entries);
    }
  }

  // Deduplicate by ID
  const seen = new Set<string>();
  const uniqueEntries = allEntries.filter((e) => {
    if (seen.has(e.id)) return false;
    seen.add(e.id);
    return true;
  });

  // Sort by use_count DESC, then updated_at DESC (FTS rank is already applied by DB)
  uniqueEntries.sort((a, b) => {
    if (b.useCount !== a.useCount) return b.useCount - a.useCount;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  // Layer B: LLM-assisted selection (optional)
  let selected = uniqueEntries;
  const llmThreshold = parseInt(process.env.KNOWLEDGE_LLM_THRESHOLD ?? '3', 10);
  if (options?.useLLMSelection && taskContext && uniqueEntries.length > llmThreshold) {
    try {
      const selectedIds = await llmSelectRelevant(taskContext, uniqueEntries, 10);
      const idOrder = new Map(selectedIds.map((id, i) => [id, i]));
      selected = uniqueEntries
        .filter((e) => idOrder.has(e.id))
        .sort((a, b) => (idOrder.get(a.id) ?? 99) - (idOrder.get(b.id) ?? 99));
      log.debug('Knowledge injection: LLM selection applied', {
        candidates: uniqueEntries.length,
        selected: selected.length,
      });
    } catch (err) {
      log.warn('Knowledge injection: LLM selection failed, using FTS results', { err });
    }
  }

  // Limit to 15 entries total
  const limited = selected.slice(0, 15);

  if (limited.length === 0) return { block: '', injectedEntryIds: [] };

  const totalCount = getTotalActiveCount();

  log.debug('Knowledge injection: found entries', {
    projectId,
    branch,
    count: limited.length,
    totalAvailable: totalCount,
    agentType,
    usedFts: !!taskContext,
    usedLlm: !!options?.useLLMSelection,
  });

  return {
    block: formatKnowledgeForContext(limited, agentType, undefined, totalCount),
    injectedEntryIds: limited.map((e) => e.id),
  };
}

/**
 * Build knowledge injection to prepend to an initial message.
 * Used for non-Claude providers (codex, opencode, cursor) that don't have
 * system prompt append.
 *
 * The message itself serves as taskContext for FTS matching (Layer A).
 *
 * Returns the original message with knowledge prepended, or unchanged
 * if no knowledge is available.
 */
export async function buildKnowledgeInjectionForMessage(
  message: string,
  projectPath: string,
  provider: string
): Promise<string> {
  try {
    const agentType = provider as 'claude' | 'codex' | 'opencode' | 'cursor';
    const useLLMSelection = process.env.KNOWLEDGE_LLM_SELECTION !== 'false';
    const { block: knowledgeBlock } = await buildKnowledgeBlock(projectPath, agentType, message, {
      useLLMSelection,
    });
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
