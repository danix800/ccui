import { knowledgeDb } from '@server/database/knowledge';
import { createLogger } from '@server/utils/logger';

import type {
  KnowledgeEntry,
  KnowledgeCategory,
  KnowledgeStatus,
  KnowledgeScope,
  CreateKnowledgeOptions,
  UpdateKnowledgeOptions,
  QueryKnowledgeOptions,
  ListKnowledgeOptions,
} from '@server/database/knowledge';

const log = createLogger(import.meta.url);

// Similarity threshold: if the top FTS result has content overlap > this,
// treat as a duplicate and update instead of inserting.
const DEDUP_SIMILARITY_THRESHOLD = 0.6;

/**
 * Compute a simple content overlap ratio between two strings.
 * Uses word-level Jaccard similarity.
 */
function contentSimilarity(a: string, b: string): number {
  const wordsA = new Set(a.toLowerCase().split(/\W+/).filter(Boolean));
  const wordsB = new Set(b.toLowerCase().split(/\W+/).filter(Boolean));
  const intersection = new Set([...wordsA].filter((w) => wordsB.has(w)));
  const union = new Set([...wordsA, ...wordsB]);
  return union.size === 0 ? 0 : intersection.size / union.size;
}

/**
 * Knowledge Repository
 *
 * Provides data access for knowledge_entries with write-time dedup,
 * FTS search, scope filtering, and use_count tracking.
 */
class KnowledgeRepository {
  /**
   * Save a new knowledge entry. Checks for near-duplicates via FTS before
   * inserting — if a highly similar entry exists in the same scope/category,
   * updates it rather than creating a duplicate.
   */
  async save(
    content: string,
    category: KnowledgeCategory,
    options: CreateKnowledgeOptions = {}
  ): Promise<{ entry: KnowledgeEntry; created: boolean }> {
    const scope = options.scope ?? 'global';

    // Write-time dedup check
    const similar = knowledgeDb.findSimilar(content, scope, category, 3);
    for (const candidate of similar) {
      const sim = contentSimilarity(content, candidate.content);
      if (sim >= DEDUP_SIMILARITY_THRESHOLD) {
        log.info('Knowledge: dedup hit, updating existing entry', {
          id: candidate.id,
          similarity: sim.toFixed(2),
        });
        // Update the existing entry with new content/metadata, bump confidence slightly
        const updatedConfidence = Math.min(
          0.95,
          (options.confidence ?? candidate.confidence) + 0.02
        );
        knowledgeDb.update(candidate.id, {
          content,
          confidence: updatedConfidence,
          evidence: options.evidence ?? candidate.evidence,
          tags: options.tags ?? candidate.tags,
        });
        const updated = knowledgeDb.getById(candidate.id);
        return { entry: updated!, created: false };
      }
    }

    // No duplicate — create new entry
    const entry = knowledgeDb.create(content, category, options);
    log.info('Knowledge: created entry', { id: entry.id, scope, category });
    return { entry, created: true };
  }

  /**
   * Find entry by ID. Increments use_count on read.
   */
  async findById(id: string, incrementUsage = true): Promise<KnowledgeEntry | null> {
    const entry = knowledgeDb.getById(id);
    if (entry && incrementUsage) {
      knowledgeDb.incrementUseCount(id);
    }
    return entry;
  }

  /**
   * Update an entry by ID.
   */
  async update(id: string, options: UpdateKnowledgeOptions): Promise<KnowledgeEntry | null> {
    const existed = knowledgeDb.getById(id);
    if (!existed) return null;

    const success = knowledgeDb.update(id, options);
    if (!success) {
      log.warn('Knowledge: update had no effect', { id });
    }
    return knowledgeDb.getById(id);
  }

  /**
   * Delete an entry by ID.
   */
  async delete(id: string): Promise<boolean> {
    const deleted = knowledgeDb.delete(id);
    if (deleted) {
      log.info('Knowledge: deleted entry', { id });
    }
    return deleted;
  }

  /**
   * Query knowledge entries with FTS and filters.
   * Increments use_count for each returned entry.
   */
  async query(options: QueryKnowledgeOptions): Promise<KnowledgeEntry[]> {
    const entries = knowledgeDb.search(options);

    // Increment use_count for each result (fire-and-forget)
    for (const e of entries) {
      knowledgeDb.incrementUseCount(e.id);
    }

    return entries;
  }

  /**
   * List knowledge entries with pagination.
   */
  async list(options: ListKnowledgeOptions): Promise<KnowledgeEntry[]> {
    return knowledgeDb.list(options);
  }

  /**
   * Create a supersession/deprecation/contest relationship.
   * - supersede: entry_id supersedes target_id (target becomes deprecated)
   * - deprecate: mark target_id as deprecated
   * - contest: mark target_id as contested
   */
  async link(
    entryId: string,
    action: 'supersede' | 'deprecate' | 'contest',
    targetId: string | null,
    reason?: string
  ): Promise<{ success: boolean; entry: KnowledgeEntry | null; target: KnowledgeEntry | null }> {
    const entry = knowledgeDb.getById(entryId);
    if (!entry) {
      return { success: false, entry: null, target: null };
    }

    let target: KnowledgeEntry | null = null;

    if (action === 'supersede' && targetId) {
      target = knowledgeDb.getById(targetId);
      if (!target) return { success: false, entry, target: null };

      // Mark the target as deprecated
      knowledgeDb.updateStatus(targetId, 'deprecated');
      // Update the superseding entry to record what it replaces
      const existingSupersedes = entry.supersedes ?? [];
      if (!existingSupersedes.includes(targetId)) {
        existingSupersedes.push(targetId);
      }
      knowledgeDb.updateStatus(entryId, 'active', existingSupersedes);
      log.info('Knowledge: superseded entry', { entryId, targetId, reason });
      target = knowledgeDb.getById(targetId);
    } else if (action === 'deprecate') {
      const deprecateId = targetId ?? entryId;
      knowledgeDb.updateStatus(deprecateId, 'deprecated');
      log.info('Knowledge: deprecated entry', { id: deprecateId, reason });
      target = knowledgeDb.getById(deprecateId);
    } else if (action === 'contest' && targetId) {
      knowledgeDb.updateStatus(targetId, 'contested');
      log.info('Knowledge: contested entry', { entryId, targetId, reason });
      target = knowledgeDb.getById(targetId);
    }

    return {
      success: true,
      entry: knowledgeDb.getById(entryId),
      target,
    };
  }
}

export default new KnowledgeRepository();
export type {
  KnowledgeEntry,
  KnowledgeCategory,
  KnowledgeStatus,
  KnowledgeScope,
  CreateKnowledgeOptions,
  UpdateKnowledgeOptions,
  QueryKnowledgeOptions,
  ListKnowledgeOptions,
};
