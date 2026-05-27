/**
 * Knowledge LLM Selection (Layer B)
 *
 * Uses a lightweight Haiku API call to select the most task-relevant
 * knowledge entries from a set of FTS candidates.
 *
 * This module is optional — controlled by KNOWLEDGE_LLM_SELECTION env var.
 * When disabled or when the API call fails, callers fall back to FTS ordering.
 */

import { getInjectionConfig } from '@server/utils/knowledge-config';
import { createLogger } from '@server/utils/logger';

import type { KnowledgeEntry } from '@server/database/knowledge';

const log = createLogger(import.meta.url);

/**
 * Use Haiku to select the most relevant knowledge entries for a task.
 *
 * @param taskContext - The user's initial message / task description
 * @param candidates - FTS candidate entries (typically 15-30)
 * @param maxSelect  - How many to pick (default 10)
 * @returns Ordered array of entry IDs (most relevant first)
 */
export async function llmSelectRelevant(
  taskContext: string,
  candidates: KnowledgeEntry[],
  maxSelect: number = 10,
  timeoutMs: number = 10000
): Promise<string[]> {
  if (candidates.length <= maxSelect) {
    return candidates.map((c) => c.id);
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    log.debug('Knowledge LLM selection: no ANTHROPIC_API_KEY, skipping');
    return candidates.slice(0, maxSelect).map((c) => c.id);
  }

  const candidateList = candidates
    .map(
      (c, i) =>
        `[${i}] (${c.category}, confidence:${c.confidence.toFixed(1)}) ${c.content.slice(0, 120)}`
    )
    .join('\n');

  const prompt = `You are selecting relevant knowledge entries for a coding task.

TASK: ${taskContext.slice(0, 500)}

CANDIDATE ENTRIES:
${candidateList}

Select the ${maxSelect} most relevant entries for this task.
Return ONLY a JSON array of indices, e.g. [0, 3, 5, 7, 2, 1, 8, 4, 9, 6]
Ordered by relevance (most relevant first). No explanation.`;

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
        max_tokens: 200,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      log.warn('Knowledge LLM selection: API error', { status: response.status });
      return candidates.slice(0, maxSelect).map((c) => c.id);
    }

    const data = (await response.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };

    const textBlock = data.content?.find((b) => b.type === 'text');
    const text = textBlock?.text?.trim();
    if (!text) {
      log.warn('Knowledge LLM selection: empty response');
      return candidates.slice(0, maxSelect).map((c) => c.id);
    }

    // Extract JSON array from response (may be wrapped in markdown code block)
    const jsonMatch = text.match(/\[[\d\s,]*\]/);
    if (!jsonMatch) {
      log.warn('Knowledge LLM selection: no JSON array found in response', {
        text: text.slice(0, 100),
      });
      return candidates.slice(0, maxSelect).map((c) => c.id);
    }

    const indices = JSON.parse(jsonMatch[0]) as number[];
    if (indices.length === 0) {
      log.debug('Knowledge LLM selection: LLM returned empty array — no relevant entries');
      return [];
    }
    const validIds = indices
      .filter((i) => Number.isInteger(i) && i >= 0 && i < candidates.length)
      .slice(0, maxSelect)
      .map((i) => candidates[i].id);

    if (validIds.length === 0) {
      log.warn('Knowledge LLM selection: no valid indices returned');
      return candidates.slice(0, maxSelect).map((c) => c.id);
    }

    log.debug('Knowledge LLM selection: success', {
      candidateCount: candidates.length,
      selectedCount: validIds.length,
    });

    return validIds;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      log.warn('Knowledge LLM selection: timed out');
    } else {
      log.warn('Knowledge LLM selection: failed', { err });
    }
    return candidates.slice(0, maxSelect).map((c) => c.id);
  } finally {
    clearTimeout(timeout);
  }
}
