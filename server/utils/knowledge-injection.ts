import { tokenizeWithJieba } from '@server/database/connection';
import { knowledgeDb } from '@server/database/knowledge';
import knowledgeRepo from '@server/repositories/knowledge';
import {
  containsCJK,
  segmentCJKText,
  CJK_STOPWORDS,
  CJK_ACTION_STOPWORDS,
} from '@server/utils/cjk-segmentation';
import { getInjectionConfig } from '@server/utils/knowledge-config';
import { formatKnowledgeCatalog } from '@server/utils/knowledge-formatter';
import { llmSelectRelevant } from '@server/utils/knowledge-llm-select';
import { createLogger } from '@server/utils/logger';
import { stripMessageMetadata } from '@server/utils/message-metadata';
import { resolveProjectId, getCurrentBranch } from '@server/utils/project-identity';

import type { KnowledgeEntry } from '@server/database/knowledge';

const log = createLogger(import.meta.url);

// ── IDF cache (TTL-based) ────────────────────────────────────────────
// getDocFrequencies() queries FTS for each keyword individually.
// Cache results for a short TTL to avoid redundant FTS queries within
// the same injection window (multiple sessions starting concurrently).
const IDF_CACHE_TTL_MS = 30_000; // 30 seconds
let idfCache: { result: Map<string, number>; key: string; expiresAt: number } | null = null;

function getCachedDocFrequencies(keywords: string[]): Map<string, number> {
  const cacheKey = keywords.slice().sort().join('|');
  const now = Date.now();
  if (idfCache && idfCache.key === cacheKey && idfCache.expiresAt > now) {
    log.debug('IDF cache hit', { keywords: keywords.length });
    return idfCache.result;
  }
  const result = knowledgeDb.getDocFrequencies(keywords);
  idfCache = { result, key: cacheKey, expiresAt: now + IDF_CACHE_TTL_MS };
  log.debug('IDF cache miss, refreshed', { keywords: keywords.length, ttlMs: IDF_CACHE_TTL_MS });
  return result;
}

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
    tokens = tokens.filter(
      (t) =>
        !CJK_STOPWORDS.has(t) && !CJK_ACTION_STOPWORDS.has(t) && !STOPWORDS.has(t) && t.length >= 2
    );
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
  return stats.total - (stats.byStatus['deprecated'] ?? 0) - (stats.byStatus['deleted'] ?? 0);
}

export interface BuildKnowledgeBlockOptions {
  /** Enable LLM-assisted selection (Layer B). Default: false. */
  useLLMSelection?: boolean;
  /** App session ID for event tracking. */
  sessionId?: string;
  /** Entry IDs to exclude from results (for dedup across turns). */
  excludeEntryIds?: string[];
}

/**
 * Build knowledge injection block for a given project path.
 * Queries the knowledge store for relevant entries and formats them as a
 * compact catalog. The model can call `query_knowledge(entry_ids=[...])` to
 * read full details on demand (progressive disclosure pattern).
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
 * Returns the formatted catalog block string, or empty string if no relevant entries.
 */

export async function buildKnowledgeBlock(
  projectPath: string,
  agentType: 'claude' | 'codex' | 'opencode' | 'cursor' = 'claude',
  taskContext?: string,
  options?: BuildKnowledgeBlockOptions
): Promise<KnowledgeBlockResult> {
  const injectionConfig = getInjectionConfig();
  if (!injectionConfig.enabled) {
    return { block: '', injectedEntryIds: [] };
  }

  const projectId = resolveProjectId(projectPath);
  const branch = getCurrentBranch(projectPath);
  const sessionId = options?.sessionId;

  // Auto-dedup: if sessionId is provided but excludeEntryIds is not,
  // automatically query session_knowledge_refs for previously injected entries.
  // This removes the burden from callers (core.ts already does this manually;
  // other callers like buildKnowledgeInjectionForMessage get it for free).
  let excludeEntryIds = options?.excludeEntryIds;
  if (!excludeEntryIds && sessionId) {
    try {
      excludeEntryIds = knowledgeRepo.getActiveSessionRefEntryIds(sessionId);
      if (excludeEntryIds.length > 0) {
        log.debug('Knowledge injection: auto-dedup from session refs', {
          sessionId: sessionId.slice(0, 12),
          count: excludeEntryIds.length,
        });
      }
    } catch (err) {
      log.warn('Knowledge injection: auto-dedup query failed, skipping', { err });
    }
  }

  // Strip injected metadata from taskContext before keyword extraction
  const cleanedTaskContext = taskContext ? stripMessageMetadata(taskContext) : taskContext;

  // Query across all relevant scopes
  const scopes: string[] = ['global', `project:${projectId}`];
  if (branch) {
    scopes.push(`branch:${branch}`);
  }
  if (sessionId) {
    scopes.push(`session:${sessionId}`);
    // Expand scopes with linked source sessions for cross-session knowledge sharing
    try {
      const linkedSources = knowledgeRepo.getLinkedSourceSessions(sessionId);
      for (const sourceId of linkedSources) {
        scopes.push(`session:${sourceId}`);
      }
      if (linkedSources.length > 0) {
        log.debug('Knowledge injection: expanded scopes with linked sessions', {
          sessionId: sessionId.slice(0, 12),
          linkedCount: linkedSources.length,
        });
      }
    } catch (err) {
      log.warn('Knowledge injection: failed to query linked sessions, skipping', { err });
    }
  }

  let allEntries: KnowledgeEntry[] = [];

  // Track injection path for event recording
  let injectionPath: 'fts' | 'fallback' | 'empty' = 'empty';
  let ftsKeywords: string[] = [];
  let ftsQuery = '';
  let candidatesBeforeFilter = 0;

  // Layer A: FTS keyword matching when taskContext is available
  if (cleanedTaskContext) {
    const keywords = extractKeywords(cleanedTaskContext);

    // Short-input skip: if the input is short and produces no discriminative
    // keywords (all tokens were stopwords), skip injection entirely.
    // A short generic input like "继续" or "提交" has no knowledge retrieval value.
    const SHORT_INPUT_THRESHOLD = 20;
    if (keywords.length === 0 && cleanedTaskContext.length < SHORT_INPUT_THRESHOLD) {
      log.info('Knowledge injection: skipping — short input with no keywords', {
        inputLen: cleanedTaskContext.length,
        input: cleanedTaskContext.slice(0, 40),
      });
      try {
        knowledgeDb.recordEvent({
          eventType: 'injection_empty',
          sessionId: sessionId,
          projectPath: projectPath,
          candidatesCount: 0,
          filteredCount: 0,
          injectedCount: 0,
          metadata: { agentType, reason: 'short_input_skip', inputLen: cleanedTaskContext.length },
        });
      } catch (e) {
        log.warn('Failed to record injection event', { err: e });
      }
      return { block: '', injectedEntryIds: [] };
    }

    if (keywords.length > 0) {
      // IDF filtering: remove keywords that appear in >50% of entries
      const totalActive = getTotalActiveCount();
      let filteredKeywords = keywords;
      if (totalActive >= 4) {
        // Only apply when corpus is large enough for DF to be meaningful
        const docFreqs = getCachedDocFrequencies(keywords);
        const dfThreshold = totalActive * 0.3;
        filteredKeywords = keywords.filter((kw) => (docFreqs.get(kw) ?? 0) <= dfThreshold);

        // Floor guarantee: keep at least 2 keywords (lowest DF)
        if (filteredKeywords.length < 2) {
          filteredKeywords = [...keywords]
            .sort((a, b) => (docFreqs.get(a) ?? 0) - (docFreqs.get(b) ?? 0))
            .slice(0, 2);
        }

        if (filteredKeywords.length < keywords.length) {
          log.info('Knowledge injection: IDF keyword filtering', {
            before: keywords,
            after: filteredKeywords,
            docFreqs: Object.fromEntries(docFreqs),
            totalActive,
          });
        }
      }

      // Use raw FTS5 OR syntax — jieba_query/simple_query don't support OR
      const rawFtsQuery = filteredKeywords.join(' OR ');
      ftsKeywords = filteredKeywords;
      ftsQuery = rawFtsQuery;
      allEntries = knowledgeRepo.query({
        rawFtsQuery,
        scopes,
        limit: 20,
        includeDeprecated: false,
      });

      if (allEntries.length > 0) {
        injectionPath = 'fts';
      }

      log.info('Knowledge injection: FTS keyword matching', {
        keywords,
        rawFtsQuery,
        ftsHits: allEntries.length,
      });
    }
  }

  // Fallback: only gotcha/preference, only when FTS produced nothing
  if (allEntries.length === 0) {
    allEntries = knowledgeRepo.query({
      scopes,
      categories: ['gotcha', 'preference'],
      minConfidence: 0.8,
      limit: 6,
      includeDeprecated: false,
    });

    log.info('Knowledge injection: fallback (gotcha/preference only)', {
      fallbackHits: allEntries.length,
    });

    if (allEntries.length > 0) {
      injectionPath = 'fallback';
    }
  }

  candidatesBeforeFilter = allEntries.length;

  // Track entry IDs dropped by filters (for per-entry drop_count observability)
  const droppedIds: string[] = [];

  // Multi-keyword hit count filter: require entries to match multiple query keywords.
  // Matches against both content AND tags to handle multilingual entries
  // (e.g., Chinese content with English tags).
  if (allEntries.length > 0 && ftsKeywords.length > 1) {
    const minHits = ftsKeywords.length <= 3 ? 1 : 2;
    const beforeHitFilter = allEntries.length;
    const hitFilterDetail: Array<{ id: string; category: string; hits: number; kept: boolean }> =
      [];
    allEntries = allEntries.filter((entry) => {
      // Combine content + tags for matching (tags are always English, content may be CJK)
      const searchable = (entry.content + ' ' + entry.tags.join(' ')).toLowerCase();
      const hitCount = ftsKeywords.filter((kw) => searchable.includes(kw.toLowerCase())).length;
      const kept = hitCount >= minHits;
      hitFilterDetail.push({
        id: entry.id.slice(0, 8),
        category: entry.category,
        hits: hitCount,
        kept,
      });
      if (!kept) droppedIds.push(entry.id);
      return kept;
    });

    if (allEntries.length < beforeHitFilter) {
      log.info('Knowledge injection: keyword hit count filter', {
        minHits,
        keywordCount: ftsKeywords.length,
        before: beforeHitFilter,
        after: allEntries.length,
        perEntry: hitFilterDetail,
      });
    }
  }

  // Dedup filter: exclude entries already injected in previous turns
  if (excludeEntryIds && excludeEntryIds.length > 0) {
    const excludeSet = new Set(excludeEntryIds);
    const beforeDedup = allEntries.length;
    allEntries = allEntries.filter((entry) => !excludeSet.has(entry.id));
    if (allEntries.length < beforeDedup) {
      log.info('Knowledge injection: dedup filter removed already-injected entries', {
        before: beforeDedup,
        after: allEntries.length,
        excludedCount: beforeDedup - allEntries.length,
      });
    }
  }

  // Build per-entry scoring detail for observability
  const perEntryScores: Array<{
    id: string;
    title: string;
    category: string;
    score: number | undefined;
    keywordHits: number;
  }> = [];

  for (const entry of allEntries) {
    const searchable = (entry.content + ' ' + entry.tags.join(' ')).toLowerCase();
    const hitCount = ftsKeywords.filter((kw) => searchable.includes(kw.toLowerCase())).length;
    perEntryScores.push({
      id: entry.id.slice(0, 8),
      title: entry.title || entry.content.slice(0, 60).replace(/\n/g, ' '),
      category: entry.category,
      score: entry.score,
      keywordHits: hitCount,
    });
  }

  // Sort by BM25 score DESC (higher = more relevant), then use_count DESC as tiebreaker
  allEntries.sort((a, b) => {
    const scoreA = a.score ?? 0;
    const scoreB = b.score ?? 0;
    if (scoreB !== scoreA) return scoreB - scoreA;
    if (b.useCount !== a.useCount) return b.useCount - a.useCount;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  // Pre-filter by confidence before LLM selection so LLM only sees entries that will survive
  const beforeConfFilter = allEntries.length;
  allEntries = allEntries.filter((e) => {
    const kept = e.confidence >= injectionConfig.minConfidence;
    if (!kept) droppedIds.push(e.id);
    return kept;
  });
  if (allEntries.length < beforeConfFilter) {
    log.debug('Knowledge injection: confidence pre-filter', {
      before: beforeConfFilter,
      after: allEntries.length,
      minConfidence: injectionConfig.minConfidence,
    });
  }

  // Layer B: LLM-assisted selection (optional)
  let selected = allEntries;
  let llmSelectionRan = false;
  const catalogSize = injectionConfig.catalogSize;
  if (allEntries.length > catalogSize && options?.useLLMSelection && cleanedTaskContext) {
    try {
      llmSelectionRan = true;
      const selectedIds = await llmSelectRelevant(
        cleanedTaskContext,
        allEntries,
        catalogSize,
        injectionConfig.llmTimeout * 1000
      );
      const idOrder = new Map(selectedIds.map((id, i) => [id, i]));
      selected = allEntries
        .filter((e) => idOrder.has(e.id))
        .sort((a, b) => (idOrder.get(a.id) ?? 99) - (idOrder.get(b.id) ?? 99));
      log.info('Knowledge injection: LLM selection applied', {
        candidates: allEntries.length,
        selected: selected.length,
      });
    } catch (err) {
      log.warn('Knowledge injection: LLM selection failed, using FTS results', { err });
    }
  }

  // Limit to catalogSize entries
  const limited = selected.slice(0, catalogSize);
  // Entries beyond the top-N cut are also drops
  if (selected.length > catalogSize) {
    for (let i = catalogSize; i < selected.length; i++) {
      droppedIds.push(selected[i].id);
    }
  }

  if (limited.length === 0) {
    try {
      knowledgeDb.recordEvent({
        eventType: 'injection_empty',
        sessionId: sessionId,
        projectPath: projectPath,
        keywords: ftsKeywords.length > 0 ? ftsKeywords : undefined,
        ftsQuery: ftsQuery || undefined,
        candidatesCount: candidatesBeforeFilter,
        filteredCount: allEntries.length,
        injectedCount: 0,
        metadata: { agentType, totalCount: getTotalActiveCount(), perEntryScores, llmSelectionRan },
      });
    } catch (e) {
      log.warn('Failed to record injection event', { err: e });
    }
    // Still increment drop counts for entries that were candidates but didn't survive
    try {
      if (droppedIds.length > 0) {
        knowledgeDb.incrementDropCounts(droppedIds);
      }
    } catch (e) {
      log.warn('Failed to increment drop counters', { err: e });
    }
    return { block: '', injectedEntryIds: [] };
  }

  const totalCount = getTotalActiveCount();

  log.info('Knowledge injection: final selection', {
    count: limited.length,
    entries: limited.map((e) => ({
      id: e.id.slice(0, 8),
      category: e.category,
      score: e.score?.toFixed(2) ?? 'n/a',
      confidence: e.confidence,
      title: e.title || e.content.slice(0, 40),
    })),
  });

  // Record injection event
  try {
    knowledgeDb.recordEvent({
      eventType: `injection_${injectionPath}` as
        | 'injection_fts'
        | 'injection_fallback'
        | 'injection_empty',
      sessionId: sessionId,
      projectPath: projectPath,
      keywords: ftsKeywords.length > 0 ? ftsKeywords : undefined,
      ftsQuery: ftsQuery || undefined,
      candidatesCount: candidatesBeforeFilter,
      filteredCount: allEntries.length,
      injectedCount: limited.length,
      injectedIds: limited.map((e) => e.id),
      metadata: { agentType, totalCount, perEntryScores, llmSelectionRan },
    });
  } catch (e) {
    log.warn('Failed to record injection event', { err: e });
  }

  // Increment per-entry observability counters
  try {
    knowledgeDb.incrementInjectionCounts(limited.map((e) => e.id));
    if (droppedIds.length > 0) {
      knowledgeDb.incrementDropCounts(droppedIds);
    }
  } catch (e) {
    log.warn('Failed to increment per-entry counters', { err: e });
  }

  return {
    block: formatKnowledgeCatalog(limited, agentType, totalCount),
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
    const injConfig = getInjectionConfig();
    if (!injConfig.enabled) return message;
    const useLLMSelection = injConfig.llmSelection;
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
