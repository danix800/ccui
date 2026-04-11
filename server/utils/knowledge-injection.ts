import { tokenizeWithJieba } from '@server/database/connection';
import { knowledgeDb } from '@server/database/knowledge';
import knowledgeRepo from '@server/repositories/knowledge';
import { containsCJK, segmentCJKText, CJK_STOPWORDS } from '@server/utils/cjk-segmentation';
import { maybeCalibrate } from '@server/utils/knowledge-calibration';
import { formatKnowledgeForContext } from '@server/utils/knowledge-formatter';
import { llmSelectRelevant } from '@server/utils/knowledge-llm-select';
import { createLogger } from '@server/utils/logger';
import { stripMessageMetadata } from '@server/utils/message-metadata';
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

const DEFAULT_THRESHOLDS: Record<string, number> = {
  gotcha: 0.3,
  preference: 0.3,
  fact: 0.5,
  pattern: 0.5,
  decision: 0.8,
};

function getThreshold(category: string): number {
  // Priority: env var > config table > hardcoded default
  const envKey = `KNOWLEDGE_MIN_SCORE_${category.toUpperCase()}`;
  if (process.env[envKey]) return parseFloat(process.env[envKey]!);

  const config = knowledgeDb.getConfig(`score_threshold_${category}`);
  if (config) return config.value;

  return DEFAULT_THRESHOLDS[category] ?? 1.0;
}

export async function buildKnowledgeBlock(
  projectPath: string,
  agentType: 'claude' | 'codex' | 'opencode' | 'cursor' = 'claude',
  taskContext?: string,
  options?: BuildKnowledgeBlockOptions
): Promise<KnowledgeBlockResult> {
  const projectId = resolveProjectId(projectPath);
  const branch = getCurrentBranch(projectPath);

  // Strip injected metadata from taskContext before keyword extraction
  const cleanedTaskContext = taskContext ? stripMessageMetadata(taskContext) : taskContext;

  // Query across all relevant scopes
  const scopes: string[] = ['global', `project:${projectId}`];
  if (branch) {
    scopes.push(`branch:${branch}`);
  }

  let allEntries: KnowledgeEntry[] = [];

  // Track injection path for event recording
  let injectionPath: 'fts' | 'fallback' | 'empty' = 'empty';
  let ftsKeywords: string[] = [];
  let ftsQuery = '';
  let candidatesBeforeFilter = 0;
  const droppedEntries: Array<{
    id: string;
    category: string;
    score: number | undefined;
    threshold: number;
  }> = [];

  // Layer A: FTS keyword matching when taskContext is available
  if (cleanedTaskContext) {
    const keywords = extractKeywords(cleanedTaskContext);

    if (keywords.length > 0) {
      // IDF filtering: remove keywords that appear in >50% of entries
      const totalActive = getTotalActiveCount();
      let filteredKeywords = keywords;
      if (totalActive >= 4) {
        // Only apply when corpus is large enough for DF to be meaningful
        const docFreqs = knowledgeDb.getDocFrequencies(keywords);
        const dfThreshold = totalActive * 0.5;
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
        minConfidence: 0.5,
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

  // Score-based filtering: category-aware thresholds
  // BM25 score (positive, higher = more relevant). Initial values — tune via env vars + logs.
  //
  // IMPORTANT: FTS5 simple tokenizer produces BM25 scores ~6 orders of magnitude lower
  // for CJK queries vs Latin queries (e.g., 0.000002 vs 0.8) due to CJK segmentation
  // producing many more tokens which dilute per-token weight. We scale thresholds down
  // for CJK queries to compensate.
  const isCJKQuery = ftsKeywords.some((kw) => containsCJK(kw));
  const cjkScale = isCJKQuery ? 1e-5 : 1;
  const SCORE_THRESHOLDS: Record<string, number> = {
    gotcha: getThreshold('gotcha') * cjkScale,
    preference: getThreshold('preference') * cjkScale,
    fact: getThreshold('fact') * cjkScale,
    pattern: getThreshold('pattern') * cjkScale,
    decision: getThreshold('decision') * cjkScale,
  };

  candidatesBeforeFilter = allEntries.length;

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

  // Count per-category candidates before filtering (used by calibration)
  const candidatesByCategory: Record<string, number> = {};
  for (const entry of allEntries) {
    candidatesByCategory[entry.category] = (candidatesByCategory[entry.category] ?? 0) + 1;
  }

  // Build per-entry scoring detail for observability
  const perEntryScores: Array<{
    id: string;
    category: string;
    score: number | undefined;
    keywordHits: number;
    kept: boolean;
    reason?: string;
  }> = [];

  const droppedFullIds: string[] = [];

  if (allEntries.length > 0 && cleanedTaskContext) {
    const beforeCount = allEntries.length;
    const filtered: KnowledgeEntry[] = [];

    for (const entry of allEntries) {
      const threshold = SCORE_THRESHOLDS[entry.category] ?? 1.0;
      const searchable = (entry.content + ' ' + entry.tags.join(' ')).toLowerCase();
      const hitCount = ftsKeywords.filter((kw) => searchable.includes(kw.toLowerCase())).length;

      if (entry.score == null || entry.score >= threshold) {
        filtered.push(entry);
        perEntryScores.push({
          id: entry.id.slice(0, 8),
          category: entry.category,
          score: entry.score,
          keywordHits: hitCount,
          kept: true,
        });
      } else {
        droppedEntries.push({
          id: entry.id.slice(0, 8),
          category: entry.category,
          score: entry.score,
          threshold,
        });
        droppedFullIds.push(entry.id);
        perEntryScores.push({
          id: entry.id.slice(0, 8),
          category: entry.category,
          score: entry.score,
          keywordHits: hitCount,
          kept: false,
          reason: `score_below_threshold(${threshold})`,
        });
      }
    }

    allEntries = filtered;

    log.info('Knowledge injection: score filtering', {
      before: beforeCount,
      after: allEntries.length,
      dropped: droppedEntries,
      thresholds: SCORE_THRESHOLDS,
    });
  }

  // Sort by use_count DESC, then updated_at DESC
  allEntries.sort((a, b) => {
    if (b.useCount !== a.useCount) return b.useCount - a.useCount;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  // Layer B: LLM-assisted selection (optional)
  let selected = allEntries;
  const llmThreshold = parseInt(process.env.KNOWLEDGE_LLM_THRESHOLD ?? '3', 10);
  if (options?.useLLMSelection && cleanedTaskContext && allEntries.length > llmThreshold) {
    try {
      const selectedIds = await llmSelectRelevant(cleanedTaskContext, allEntries, 10);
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

  // Limit to 10 entries total (down from 15)
  const limited = selected.slice(0, 10);

  if (limited.length === 0) {
    try {
      knowledgeDb.recordEvent({
        eventType: 'injection_empty',
        projectPath: projectPath,
        keywords: ftsKeywords.length > 0 ? ftsKeywords : undefined,
        ftsQuery: ftsQuery || undefined,
        candidatesCount: candidatesBeforeFilter,
        filteredCount: 0,
        injectedCount: 0,
        metadata: { perEntryScores },
      });
    } catch (e) {
      log.warn('Failed to record injection event', { err: e });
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
      contentPreview: e.content.slice(0, 40),
    })),
  });

  // Record injection event
  try {
    knowledgeDb.recordEvent({
      eventType: `injection_${injectionPath}` as
        | 'injection_fts'
        | 'injection_fallback'
        | 'injection_empty',
      projectPath: projectPath,
      keywords: ftsKeywords.length > 0 ? ftsKeywords : undefined,
      ftsQuery: ftsQuery || undefined,
      candidatesCount: candidatesBeforeFilter,
      filteredCount: allEntries.length,
      injectedCount: limited.length,
      injectedIds: limited.map((e) => e.id),
      dropped: droppedEntries.length > 0 ? droppedEntries : undefined,
      metadata: { thresholds: SCORE_THRESHOLDS, candidatesByCategory, perEntryScores },
    });
  } catch (e) {
    log.warn('Failed to record injection event', { err: e });
  }

  // Increment per-entry observability counters
  try {
    knowledgeDb.incrementInjectionCounts(limited.map((e) => e.id));
    if (droppedFullIds.length > 0) {
      knowledgeDb.incrementDropCounts(droppedFullIds);
    }
  } catch (e) {
    log.warn('Failed to increment per-entry counters', { err: e });
  }

  // Trigger threshold auto-calibration check
  try {
    maybeCalibrate();
  } catch (e) {
    log.warn('Knowledge calibration check failed', { err: e });
  }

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
