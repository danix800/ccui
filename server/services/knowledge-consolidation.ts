/**
 * Knowledge Consolidation Service (Phase 2: Second-order extraction)
 *
 * Clusters related knowledge entries by shared tags and uses an LLM
 * to extract higher-order patterns. Produces new 'pattern' entries
 * with sourceType 'consolidation'.
 */

import { knowledgeDb } from '@server/database/knowledge';
import { clusterByTags } from '@server/utils/knowledge-clustering';
import { getInjectionConfig } from '@server/utils/knowledge-config';
import { createLogger } from '@server/utils/logger';

import type { KnowledgeCategory, KnowledgeScope } from '@server/database/knowledge';
import type { ClusterEntry } from '@server/utils/knowledge-clustering';

const log = createLogger(import.meta.url);

/** Max source entries per consolidation run to avoid token explosion. */
const MAX_SOURCE_ENTRIES = 50;

export interface ConsolidateOptions {
  scope?: string;
  category?: string;
  minEntries?: number;
  dryRun?: boolean;
}

export interface ConsolidatePattern {
  title: string;
  content: string;
  sourceIds: string[];
  cluster: { sharedTags: string[]; entryCount: number };
}

export interface ConsolidateResult {
  clustersFound: number;
  patternsCreated: number;
  patterns: ConsolidatePattern[];
}

/**
 * Call the Anthropic Messages API to extract a pattern from a cluster.
 * Returns the pattern text, or null if no pattern found.
 */
async function extractPattern(
  entries: ClusterEntry[],
  sharedTags: string[],
  timeoutMs: number = 30000
): Promise<{ title: string; content: string } | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    log.warn('Knowledge consolidation: no ANTHROPIC_API_KEY, skipping LLM call');
    return null;
  }

  const entryList = entries
    .map((e, i) => `${i + 1}. [${e.id.slice(0, 8)}] ${e.title || '(untitled)'}: ${e.content}`)
    .join('\n');

  const prompt = `Below are ${entries.length} related knowledge entries (shared tags: ${sharedTags.join(', ')}):

${entryList}

If these entries contain a distillable higher-order pattern, best practice, or recurring theme, describe it concisely in 1-3 sentences.

Respond in this exact JSON format:
{"title": "short title", "content": "pattern description"}

If there is no meaningful pattern to extract, respond with exactly: NO_PATTERN`;

  const baseUrl = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${baseUrl}/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: getInjectionConfig().llmModel,
        max_tokens: 300,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      log.warn('Knowledge consolidation: LLM API error', { status: response.status });
      return null;
    }

    const data = (await response.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };

    const textBlock = data.content?.find((b) => b.type === 'text');
    const text = textBlock?.text?.trim();
    if (!text) {
      log.warn('Knowledge consolidation: empty LLM response');
      return null;
    }

    if (text.includes('NO_PATTERN')) {
      log.debug('Knowledge consolidation: LLM found no pattern', {
        clusterSize: entries.length,
        sharedTags,
      });
      return null;
    }

    // Parse JSON response
    const jsonMatch = text.match(/\{[\s\S]*"title"[\s\S]*"content"[\s\S]*\}/);
    if (!jsonMatch) {
      log.warn('Knowledge consolidation: could not parse LLM response', {
        text: text.slice(0, 200),
      });
      return null;
    }

    const parsed = JSON.parse(jsonMatch[0]) as { title?: string; content?: string };
    if (!parsed.title || !parsed.content) {
      log.warn('Knowledge consolidation: parsed response missing fields');
      return null;
    }

    return { title: parsed.title, content: parsed.content };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      log.warn('Knowledge consolidation: LLM call timed out');
    } else {
      log.warn('Knowledge consolidation: LLM call failed', { err });
    }
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Consolidate knowledge entries: cluster by shared tags and extract
 * higher-order patterns using LLM.
 */
export async function consolidateKnowledge(
  options: ConsolidateOptions = {}
): Promise<ConsolidateResult> {
  const { scope = 'global', category, minEntries = 5, dryRun = false } = options;

  log.info('Knowledge consolidation started', { scope, category, minEntries, dryRun });

  // 1. Query active entries (exclude consolidation-sourced to avoid recursion)
  const listResult = knowledgeDb.list({
    scope: scope as KnowledgeScope,
    category: category as KnowledgeCategory | undefined,
    status: 'active',
    sortBy: 'confidence',
    limit: MAX_SOURCE_ENTRIES,
  });

  // Filter out consolidation-sourced entries
  const sourceEntries = listResult.entries.filter((e) => e.sourceType !== 'consolidation');

  if (sourceEntries.length < minEntries) {
    log.info('Knowledge consolidation: not enough entries', {
      found: sourceEntries.length,
      required: minEntries,
    });
    return { clustersFound: 0, patternsCreated: 0, patterns: [] };
  }

  // 2. Cluster by tags
  const clusterInput: ClusterEntry[] = sourceEntries.map((e) => ({
    id: e.id,
    title: e.title,
    content: e.content,
    tags: e.tags,
    confidence: e.confidence,
  }));

  const clusters = clusterByTags(clusterInput);

  if (clusters.length === 0) {
    log.info('Knowledge consolidation: no clusters found');
    return { clustersFound: 0, patternsCreated: 0, patterns: [] };
  }

  // 3. For each cluster, call LLM to extract patterns
  const patterns: ConsolidatePattern[] = [];

  for (const cluster of clusters) {
    const pattern = await extractPattern(cluster.entries, cluster.sharedTags);
    if (!pattern) continue;

    const patternResult: ConsolidatePattern = {
      title: pattern.title,
      content: pattern.content,
      sourceIds: cluster.entryIds,
      cluster: {
        sharedTags: cluster.sharedTags,
        entryCount: cluster.entries.length,
      },
    };

    if (!dryRun) {
      // Create new pattern entry
      const entry = knowledgeDb.create(pattern.content, 'pattern', {
        title: pattern.title,
        sourceType: 'consolidation',
        scope: scope as KnowledgeScope,
        tags: cluster.sharedTags,
        confidence: 0.5,
        evidence: cluster.entryIds,
      });

      // Record consolidation event
      knowledgeDb.recordEvent({
        eventType: 'consolidation',
        entryId: entry.id,
        metadata: {
          sourceIds: cluster.entryIds,
          sharedTags: cluster.sharedTags,
          clusterSize: cluster.entries.length,
        },
      });

      log.info('Knowledge consolidation: pattern created', {
        entryId: entry.id,
        title: pattern.title,
        sourceCount: cluster.entryIds.length,
      });
    } else {
      log.info('Knowledge consolidation: pattern found (dry run)', {
        title: pattern.title,
        sourceCount: cluster.entryIds.length,
      });
    }

    patterns.push(patternResult);
  }

  log.info('Knowledge consolidation completed', {
    clustersFound: clusters.length,
    patternsCreated: patterns.length,
    dryRun,
  });

  return {
    clustersFound: clusters.length,
    patternsCreated: patterns.length,
    patterns,
  };
}
