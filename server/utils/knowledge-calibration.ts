import { knowledgeDb } from '@server/database/knowledge';
import { createLogger } from '@server/utils/logger';

import type { KnowledgeEventType } from '@server/database/knowledge';

const log = createLogger(import.meta.url);

const DEFAULT_CATEGORIES = ['gotcha', 'preference', 'fact', 'pattern', 'decision'] as const;

/**
 * In-memory injection counter to avoid hitting DB on every call.
 * Only checks DB when counter reaches the check interval.
 */
let injectionCounter = 0;
const CHECK_INTERVAL = 10; // Check DB every N injections

/**
 * Check if enough events have accumulated to trigger a calibration cycle.
 * Called after each buildKnowledgeBlock() invocation.
 * Uses an in-memory counter to avoid DB queries on every call.
 */
export function maybeCalibrate(): void {
  injectionCounter++;
  if (injectionCounter < CHECK_INTERVAL) return;
  injectionCounter = 0;
  const windowConfig = knowledgeDb.getConfig('calibration_window');
  const windowSize = windowConfig?.value ?? 50;

  // Find last calibration timestamp
  const lastAdjustment = knowledgeDb.getRecentEvents(['threshold_adjusted'], 1);
  const since =
    lastAdjustment.length > 0 ? (lastAdjustment[0].created_at as string) : '1970-01-01T00:00:00Z';

  const injectionTypes: KnowledgeEventType[] = [
    'injection_fts',
    'injection_fallback',
    'injection_empty',
  ];
  const count = knowledgeDb.countEventsSince(since, injectionTypes);

  if (count < windowSize) return;

  log.info('Knowledge calibration: threshold adjustment triggered', {
    eventsSinceLastCal: count,
    window: windowSize,
  });
  calibrateAllCategories(since);
}

function calibrateAllCategories(since: string): void {
  const injectionTypes: KnowledgeEventType[] = ['injection_fts', 'injection_fallback'];
  const events = knowledgeDb.getRecentEvents(injectionTypes, 200);

  // Filter to events since last calibration using normalized comparison
  const sinceNorm = since.replace('T', ' ').replace('Z', '');
  const relevant = events.filter((e) => {
    const ts = (e.created_at as string).replace('T', ' ').replace('Z', '');
    return ts > sinceNorm;
  });
  if (relevant.length < 20) return; // Not enough data

  for (const category of DEFAULT_CATEGORIES) {
    calibrateCategory(category, relevant, since);
  }
}

function calibrateCategory(
  category: string,
  events: Array<{ event_type: string; [key: string]: unknown }>,
  since: string
): void {
  const configKey = `score_threshold_${category}`;
  const config = knowledgeDb.getConfig(configKey);
  if (!config) return;

  const currentThreshold = config.value;
  const minBound = config.minBound ?? 0.1;
  const maxBound = config.maxBound ?? 10.0;

  // Calculate filter rate for this category from dropped entries and per-category candidates
  let totalCandidates = 0;
  let totalDropped = 0;

  for (const event of events) {
    try {
      // Use per-category candidate counts from metadata if available
      const metadata = event.metadata ? JSON.parse(event.metadata as string) : null;
      const catCandidates = metadata?.candidatesByCategory?.[category] as number | undefined;

      const dropped = event.dropped
        ? (JSON.parse(event.dropped as string) as Array<{ category: string }>)
        : [];
      const catDropped = dropped.filter((d) => d.category === category).length;

      if (catCandidates != null) {
        // Accurate count from recorded metadata
        totalCandidates += catCandidates;
        totalDropped += catDropped;
      } else if (catDropped > 0) {
        // Legacy fallback: estimate candidates from dropped + 1
        totalDropped += catDropped;
        totalCandidates += catDropped + 1;
      }
    } catch {
      // Skip malformed events
    }
  }

  if (totalCandidates < 5) return; // Not enough category-specific data

  const filterRate = totalDropped / totalCandidates;

  // Check for negative relevance feedback signals for THIS category
  const negativeRelevance = knowledgeDb.countNegativeFeedbackByCategory(category, since);

  let newThreshold = currentThreshold;
  let reason = '';

  if (filterRate > 0.7) {
    // Too aggressive — dropping too many, lower threshold
    newThreshold = currentThreshold * 0.8;
    reason = `filter_rate=${filterRate.toFixed(2)} > 0.7, lowering`;
  } else if (filterRate < 0.1) {
    // Too permissive — letting too much through, raise threshold
    newThreshold = currentThreshold * 1.2;
    reason = `filter_rate=${filterRate.toFixed(2)} < 0.1, raising`;
  }

  // Factor in negative relevance feedback
  if (negativeRelevance > 3) {
    newThreshold *= 1.1;
    reason += (reason ? '; ' : '') + `negative_relevance=${negativeRelevance} > 3, biasing up`;
  }

  // Clamp to guardrails
  newThreshold = Math.max(minBound, Math.min(maxBound, newThreshold));

  // Only update if meaningful change (>1%)
  if (Math.abs(newThreshold - currentThreshold) / currentThreshold < 0.01) return;

  knowledgeDb.setConfig(configKey, newThreshold, 'auto');

  // Record adjustment event
  knowledgeDb.recordEvent({
    eventType: 'threshold_adjusted',
    configKey,
    oldValue: currentThreshold,
    newValue: newThreshold,
    metadata: { reason, filterRate, negativeRelevance, totalCandidates, totalDropped },
  });

  log.info('Knowledge calibration: threshold adjusted', {
    category,
    oldThreshold: currentThreshold.toFixed(3),
    newThreshold: newThreshold.toFixed(3),
    reason,
  });
}
