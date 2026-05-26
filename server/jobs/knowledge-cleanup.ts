import { knowledgeDb } from '@server/database/knowledge';
import { normalizeRelativeDates } from '@server/utils/content-normalizer';
import {
  contentSimilarity,
  MERGE_THRESHOLD,
  CONFLICT_LOWER,
} from '@server/utils/content-similarity';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface CleanupStats {
  decayed: number;
  deprecated: number;
  resolved: number;
  merged: number;
  conflictsDetected: number;
  normalized: number;
  purgedDeprecated: number;
  purgedDeleted: number;
}

type GroupedEntry = {
  id: string;
  content: string;
  scope: string;
  category: string;
  confidence: number;
};

/**
 * Group active non-seed entries by scope+category.
 * Shared by mergeDuplicateEntries and scanForConflicts.
 */
function groupActiveEntries(): Map<string, GroupedEntry[]> {
  const entries = knowledgeDb.getActiveNonSeedEntries();
  const groups = new Map<string, GroupedEntry[]>();
  for (const e of entries) {
    const key = `${e.scope}|${e.category}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(e);
  }
  return groups;
}

/**
 * Phase 1.1: Merge duplicate entries with Jaccard >= 0.6.
 * Keeps the higher-confidence entry, deprecates the lower one.
 */
export function mergeDuplicateEntries(): number {
  const groups = groupActiveEntries();
  let merged = 0;
  const processed = new Set<string>();

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    // Entries are already sorted by confidence DESC from the query
    for (let i = 0; i < group.length; i++) {
      if (processed.has(group[i].id)) continue;
      for (let j = i + 1; j < group.length; j++) {
        if (processed.has(group[j].id)) continue;
        const sim = contentSimilarity(group[i].content, group[j].content);
        if (sim >= MERGE_THRESHOLD) {
          const winnerId = group[i].id;
          const loserId = group[j].id;
          knowledgeDb.updateStatus(loserId, 'deprecated');
          knowledgeDb.appendSupersedes(winnerId, loserId);
          knowledgeDb.recordEvent({
            eventType: 'auto_merge',
            metadata: { winnerId, loserId, similarity: +sim.toFixed(3) },
          });
          processed.add(loserId);
          merged++;
          log.debug('Merged duplicate entry', { winnerId, loserId, similarity: sim.toFixed(3) });
        }
      }
    }
  }

  if (merged > 0) {
    log.info('Duplicate entries merged', { count: merged });
  }
  return merged;
}

/**
 * Phase 1.2: Scan for potential conflicts — entries with similarity in [0.3, 0.6).
 * Marks both entries as contested for human review.
 */
export function scanForConflicts(): number {
  const groups = groupActiveEntries();
  let detected = 0;

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const sim = contentSimilarity(group[i].content, group[j].content);
        if (sim >= CONFLICT_LOWER && sim < MERGE_THRESHOLD) {
          knowledgeDb.updateStatus(group[i].id, 'contested');
          knowledgeDb.updateStatus(group[j].id, 'contested');
          knowledgeDb.recordEvent({
            eventType: 'auto_conflict',
            metadata: {
              entryA: group[i].id,
              entryB: group[j].id,
              similarity: +sim.toFixed(3),
            },
          });
          detected++;
          log.debug('Conflict detected', {
            entryA: group[i].id,
            entryB: group[j].id,
            similarity: sim.toFixed(3),
          });
        }
      }
    }
  }

  if (detected > 0) {
    log.info('Conflicts detected', { count: detected });
  }
  return detected;
}

/**
 * Phase 1.3: Normalize relative dates in entry content to absolute dates.
 * Idempotent: already-absolute dates are left unchanged.
 */
export function normalizeContent(): number {
  const entries = knowledgeDb.getActiveNonSeedEntries();
  let count = 0;

  for (const entry of entries) {
    const fullEntry = knowledgeDb.getById(entry.id);
    if (!fullEntry) continue;

    const { normalized: newContent, changed } = normalizeRelativeDates(
      fullEntry.content,
      fullEntry.updatedAt
    );

    if (changed) {
      knowledgeDb.update(entry.id, { content: newContent });
      knowledgeDb.recordEvent({
        eventType: 'normalization',
        entryId: entry.id,
        metadata: {
          before: fullEntry.content.slice(0, 200),
          after: newContent.slice(0, 200),
        },
      });
      count++;
      log.debug('Normalized entry content', { entryId: entry.id });
    }
  }

  if (count > 0) {
    log.info('Entries normalized', { count });
  }
  return count;
}

export function runKnowledgeCleanup(): CleanupStats {
  const decayed = knowledgeDb.decayStaleEntries(1, 0.01, 0.1);
  const deprecated = knowledgeDb.deprecateLowConfidence(0.3, 1);
  const resolved = knowledgeDb.resolveContestedEntries(0.3, 7);

  // Knowledge hygiene stages (after resolve, before purge)
  const merged = mergeDuplicateEntries();
  const conflictsDetected = scanForConflicts();
  const normalized = normalizeContent();

  const { deprecated: purgedDeprecated, deleted: purgedDeleted } = knowledgeDb.purgeOldEntries(
    90,
    30
  );

  const stats: CleanupStats = {
    decayed,
    deprecated,
    resolved,
    merged,
    conflictsDetected,
    normalized,
    purgedDeprecated,
    purgedDeleted,
  };

  const hasActivity = Object.values(stats).some((v) => v > 0);
  if (hasActivity) {
    log.info('Knowledge cleanup completed', { ...stats });
  }

  return stats;
}
