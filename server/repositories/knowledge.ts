import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { db } from '@server/database/connection';
import { knowledgeDb, sessionLinksDb } from '@server/database/knowledge';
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

// Minimum Jaccard similarity to include in warnings
const SIMILARITY_THRESHOLD = 0.3;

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

export interface SimilarEntry {
  entry: KnowledgeEntry;
  similarity: number;
  matchedBy: 'content' | 'title' | 'both';
}

/**
 * Knowledge Repository
 *
 * Provides data access for knowledge_entries with write-time similarity
 * warnings, FTS search, scope filtering, and use_count tracking.
 */
class KnowledgeRepository {
  /**
   * Save a new knowledge entry. Always creates a new entry.
   * Checks for similar entries (by content and title) and returns them as
   * warnings — the agent/user decides whether to supersede, deprecate, or keep both.
   */
  save(
    content: string,
    category: KnowledgeCategory,
    options: CreateKnowledgeOptions = {}
  ): { entry: KnowledgeEntry; created: true; similarEntries: SimilarEntry[] } {
    const scope = options.scope ?? 'global';
    const title = options.title ?? '';

    // Always create the new entry
    const entry = knowledgeDb.create(content, category, options);
    log.info('Knowledge: created entry', { id: entry.id, scope, category });

    // Auto-deprecate entries listed in supersedes
    const supersedes = options.supersedes ?? [];
    for (const targetId of supersedes) {
      const target = knowledgeDb.getById(targetId);
      if (target && target.status !== 'deprecated') {
        knowledgeDb.updateStatus(targetId, 'deprecated');
        log.info('Knowledge: auto-deprecated superseded entry', {
          newId: entry.id,
          targetId,
        });
      }
    }

    // Find similar entries by content (FTS on full index: title+content+tags+category)
    const similarEntries = this.findSimilarEntries(entry.id, content, title, scope, category);

    // Record event if similar entries found
    if (similarEntries.length > 0) {
      log.info('Knowledge: similar entries found', {
        newId: entry.id,
        similar: similarEntries.map((s) => ({
          id: s.entry.id,
          similarity: s.similarity.toFixed(2),
          matchedBy: s.matchedBy,
        })),
      });
      knowledgeDb.recordEvent({
        eventType: 'potential_duplicate',
        entryId: entry.id,
        metadata: {
          similarEntries: similarEntries.map((s) => ({
            id: s.entry.id,
            title: s.entry.title,
            category: s.entry.category,
            similarity: +s.similarity.toFixed(2),
            matchedBy: s.matchedBy,
          })),
        },
      });
    }

    return { entry, created: true, similarEntries };
  }

  /**
   * Find similar entries by content and title in one pass.
   * Uses FTS to recall candidates from both content and title, then scores
   * each candidate by Jaccard content similarity.
   */
  private findSimilarEntries(
    excludeId: string,
    content: string,
    title: string,
    scope: string,
    category: string
  ): SimilarEntry[] {
    const seen = new Map<string, SimilarEntry>();

    // Content-based candidates (using findSimilar — FTS on first 100 chars)
    const contentCandidates = knowledgeDb.findSimilar(content, scope, category, 5);
    for (const c of contentCandidates) {
      if (c.id === excludeId) continue;
      const sim = contentSimilarity(content, c.content);
      if (sim >= SIMILARITY_THRESHOLD) {
        seen.set(c.id, { entry: c, similarity: sim, matchedBy: 'content' });
      }
    }

    // Title-based candidates (FTS on title column)
    if (title.length >= 3) {
      const titleCandidates = knowledgeDb.findByTitle(title, scope, excludeId, 5);
      for (const t of titleCandidates) {
        if (t.id === excludeId) continue;
        const existing = seen.get(t.id);
        if (existing) {
          existing.matchedBy = 'both';
        } else {
          const sim = contentSimilarity(content, t.content);
          seen.set(t.id, { entry: t, similarity: sim, matchedBy: 'title' });
        }
      }
    }

    // Sort by similarity descending
    return [...seen.values()].sort((a, b) => b.similarity - a.similarity);
  }

  /**
   * Reinforce a knowledge entry's confidence.
   * If absoluteConfidence is provided, set it directly (human confirm).
   * Otherwise, bump by +0.05 (session citation).
   */
  reinforce(id: string, absoluteConfidence?: number): { success: boolean; confidence: number } {
    if (absoluteConfidence !== undefined) {
      const clamped = Math.min(0.95, Math.max(0, absoluteConfidence));
      knowledgeDb.update(id, { confidence: clamped });
    } else {
      knowledgeDb.reinforceConfidence(id, 0.05, 0.95);
    }
    const entry = knowledgeDb.getById(id);
    return { success: !!entry, confidence: entry?.confidence ?? 0 };
  }

  /**
   * Find entry by ID. Increments use_count on read.
   */
  findById(id: string, incrementUsage = true): KnowledgeEntry | null {
    const entry = knowledgeDb.getById(id);
    if (entry && incrementUsage) {
      knowledgeDb.incrementUseCount(id);
    }
    return entry;
  }

  /**
   * Update an entry by ID.
   */
  update(id: string, options: UpdateKnowledgeOptions): KnowledgeEntry | null {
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
  delete(id: string): boolean {
    const deleted = knowledgeDb.delete(id);
    if (deleted) {
      log.info('Knowledge: deleted entry', { id });
    }
    return deleted;
  }

  /**
   * Query knowledge entries with FTS and filters.
   */
  query(options: QueryKnowledgeOptions): KnowledgeEntry[] {
    return knowledgeDb.search(options);
  }

  /**
   * List knowledge entries with pagination.
   */
  list(options: ListKnowledgeOptions): { entries: KnowledgeEntry[]; totalCount: number } {
    return knowledgeDb.list(options);
  }

  /**
   * Create a supersession/deprecation/contest relationship.
   * - supersede: entry_id supersedes target_id (target becomes deprecated)
   * - deprecate: mark target_id as deprecated
   * - contest: mark target_id as contested
   */
  link(
    entryId: string,
    action: 'supersede' | 'deprecate' | 'contest',
    targetId: string | null,
    reason?: string
  ): { success: boolean; entry: KnowledgeEntry | null; target: KnowledgeEntry | null } {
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

  /**
   * Check if a session already has knowledge entries saved via save_knowledge.
   * Used to decide whether to auto-extract from session summary.
   */
  hasEntriesForSession(sessionId: string): boolean {
    return knowledgeDb.countBySourceId(sessionId) > 0;
  }

  /**
   * Get aggregate stats for knowledge entries.
   */
  stats(): {
    total: number;
    byScope: Record<string, number>;
    byCategory: Record<string, number>;
    byStatus: Record<string, number>;
  } {
    return knowledgeDb.stats();
  }

  /**
   * Get detailed metrics for observability.
   */
  metrics(days: number = 7) {
    return knowledgeDb.metrics(days);
  }

  // ── Session Knowledge Refs ──────────────────────────────────────────

  addSessionRefs(
    sessionId: string,
    entryIds: string[],
    refType: string,
    clientMessageId?: string
  ): void {
    for (const entryId of entryIds) {
      knowledgeDb.addSessionRef(sessionId, entryId, refType, clientMessageId);
    }
  }

  /**
   * Get entry IDs of active (non-cleared) session refs.
   * Used for dedup: only active refs prevent re-injection.
   */
  getActiveSessionRefEntryIds(sessionId: string): string[] {
    return knowledgeDb.getActiveSessionRefEntryIds(sessionId);
  }

  clearSessionRefsBefore(sessionId: string, before: string): number {
    return knowledgeDb.clearSessionRefsBefore(sessionId, before);
  }

  getSessionRefsWithEntries(sessionId: string): Array<{
    entry: KnowledgeEntry;
    refType: string;
    feedback: string | null;
    clientMessageId: string | null;
    createdAt: string;
    clearedAt: string | null;
  }> {
    const refs = knowledgeDb.getSessionRefs(sessionId);
    const feedbacks = knowledgeDb.getFeedbacksForSession(sessionId);
    const feedbackMap = new Map(feedbacks.map((f) => [f.entryId, f.rating]));

    return refs
      .map((ref) => {
        const entry = knowledgeDb.getById(ref.entryId);
        if (!entry) {
          return null;
        }
        return {
          entry,
          refType: ref.refType,
          feedback: feedbackMap.get(ref.entryId) ?? null,
          clientMessageId: ref.clientMessageId,
          createdAt: ref.createdAt,
          clearedAt: ref.clearedAt,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
  }

  // ── Knowledge Feedback ──────────────────────────────────────────────

  submitFeedback(
    entryId: string,
    sessionId: string,
    rating: 'good' | 'poor',
    refType: string,
    ratingType: 'relevance' | 'quality' = 'relevance',
    source: 'human' | 'agent' = 'human'
  ): { success: boolean; confidence: number } {
    // Only quality feedback adjusts confidence directly
    if (ratingType === 'quality') {
      const delta =
        rating === 'good' ? (source === 'human' ? 0.15 : 0.05) : source === 'human' ? -0.15 : -0.05;

      knowledgeDb.reinforceConfidence(entryId, delta, 0.95);

      // Clamp confidence to floor 0.1
      const entry = knowledgeDb.getById(entryId);
      if (entry && entry.confidence < 0.1) {
        knowledgeDb.update(entryId, { confidence: 0.1 });
      }
    }

    // Append feedback log with extended fields
    knowledgeDb.insertFeedbackExtended(entryId, sessionId, rating, refType, ratingType, source);

    // Record event for observability
    knowledgeDb.recordEvent({
      eventType: ratingType === 'quality' ? 'feedback_quality' : 'feedback_relevance',
      sessionId,
      entryId,
      ratingType,
      rating: rating === 'good' ? 'positive' : 'negative',
      feedbackSource: source,
    });

    const updated = knowledgeDb.getById(entryId);
    return { success: !!updated, confidence: updated?.confidence ?? 0 };
  }

  getEntryFeedback(entryId: string): {
    feedbacks: Array<{
      sessionId: string;
      rating: string;
      refType: string;
      createdAt: string;
    }>;
    summary: { good: number; neutral: number; poor: number };
  } {
    const feedbacks = knowledgeDb.getFeedbacksByEntry(entryId);
    const summary = { good: 0, neutral: 0, poor: 0 };
    for (const f of feedbacks) {
      if (f.rating in summary) summary[f.rating as keyof typeof summary]++;
    }
    return { feedbacks, summary };
  }

  // ── Observability ──────────────────────────────────────────────────

  getObservabilityStats(days: number = 7): {
    injection: {
      totalEvents: number;
      ftsHitRate: number;
      fallbackRate: number;
      emptyRate: number;
      avgInjectedCount: number;
      filterRate: number;
    };
    feedback: {
      relevance: { positive: number; negative: number };
      quality: { positive: number; negative: number };
      bySource: { human: number; agent: number };
    };
    extraction: {
      totalExtracted: number;
      sessionsProcessed: number;
      pendingSessions: number;
      survivalRate: number;
      citationRate: number;
      avgCurrentConfidence: number;
      dedupSkipRate: number;
    };
    sourceBreakdown: Record<string, number>;
  } {
    // Clamp days to a reasonable range
    const clampedDays = Math.min(Math.max(days, 1), 365);
    const daysStr = `-${clampedDays} days`;

    // Injection stats
    const injectionEvents = db
      .prepare(
        `SELECT event_type, injected_count, candidates_count, filtered_count
         FROM knowledge_events
         WHERE event_type IN ('injection_fts', 'injection_fallback', 'injection_empty')
           AND created_at > datetime('now', ?)`
      )
      .all(daysStr) as Array<{
      event_type: string;
      injected_count: number | null;
      candidates_count: number | null;
      filtered_count: number | null;
    }>;

    const total = injectionEvents.length;
    const ftsCount = injectionEvents.filter((e) => e.event_type === 'injection_fts').length;
    const fallbackCount = injectionEvents.filter(
      (e) => e.event_type === 'injection_fallback'
    ).length;
    const emptyCount = injectionEvents.filter((e) => e.event_type === 'injection_empty').length;
    const totalInjected = injectionEvents.reduce((sum, e) => sum + (e.injected_count ?? 0), 0);
    const totalCandidates = injectionEvents.reduce((sum, e) => sum + (e.candidates_count ?? 0), 0);
    const totalFiltered = injectionEvents.reduce((sum, e) => sum + (e.filtered_count ?? 0), 0);

    // Feedback stats
    const feedbackRows = db
      .prepare(
        `SELECT rating_type, rating, source, COUNT(*) as cnt
         FROM knowledge_feedback
         WHERE created_at > datetime('now', ?)
         GROUP BY rating_type, rating, source`
      )
      .all(daysStr) as Array<{ rating_type: string; rating: string; source: string; cnt: number }>;

    const feedback = {
      relevance: { positive: 0, negative: 0 },
      quality: { positive: 0, negative: 0 },
      bySource: { human: 0, agent: 0 },
    };
    for (const row of feedbackRows) {
      const dim = row.rating_type === 'quality' ? 'quality' : 'relevance';
      const pol = row.rating === 'good' ? 'positive' : 'negative';
      feedback[dim][pol] += row.cnt;
      const src = row.source === 'agent' ? 'agent' : 'human';
      feedback.bySource[src] += row.cnt;
    }

    // ── Extraction (Archaeology) stats ──────────────────────────────────

    // Source type breakdown (filtered by time window)
    const sourceTypeRows = db
      .prepare(
        `SELECT source_type, COUNT(*) as cnt FROM knowledge_entries WHERE status != 'deprecated' AND created_at > datetime('now', ?) GROUP BY source_type`
      )
      .all(daysStr) as Array<{ source_type: string; cnt: number }>;
    const sourceBreakdown: Record<string, number> = {};
    for (const row of sourceTypeRows) {
      sourceBreakdown[row.source_type] = row.cnt;
    }

    const extraction = {
      totalExtracted: 0,
      sessionsProcessed: 0,
      pendingSessions: 0,
      survivalRate: 0,
      citationRate: 0,
      avgCurrentConfidence: 0,
      dedupSkipRate: 0,
    };

    try {
      // totalExtracted — count entries with source_type='extraction' within time window,
      // falling back to extraction_progress.extracted_count sum if none found
      // (archaeology agents may save with default source_type='session')
      const extractedRow = db
        .prepare(
          `SELECT COUNT(*) as cnt FROM knowledge_entries WHERE source_type = 'extraction' AND created_at > datetime('now', ?)`
        )
        .get(daysStr) as { cnt: number };
      if (extractedRow.cnt > 0) {
        extraction.totalExtracted = extractedRow.cnt;
      } else {
        const progressSum = db
          .prepare(
            `SELECT COALESCE(SUM(extracted_count), 0) as total FROM extraction_progress WHERE last_processed_at > datetime('now', ?)`
          )
          .get(daysStr) as { total: number };
        extraction.totalExtracted = progressSum.total;
      }

      // sessionsProcessed (within time window) + pendingSessions (global — always want full count)
      const processedCount = (
        db
          .prepare(
            `SELECT COUNT(*) as cnt FROM extraction_progress WHERE processed_up_to > 0 AND last_processed_at > datetime('now', ?)`
          )
          .get(daysStr) as { cnt: number }
      ).cnt;
      const pendingCount = (
        db
          .prepare(
            `SELECT COUNT(*) as cnt FROM extraction_progress WHERE total_messages = 0 OR processed_up_to < total_messages`
          )
          .get() as { cnt: number }
      ).cnt;
      extraction.sessionsProcessed = processedCount;
      extraction.pendingSessions = pendingCount;

      // survivalRate (entries older than 30 days)
      const survivalRow = db
        .prepare(
          `SELECT
             COUNT(CASE WHEN status = 'active' THEN 1 END) as survived,
             COUNT(*) as total
           FROM knowledge_entries
           WHERE source_type = 'extraction'
             AND created_at < datetime('now', '-30 days')`
        )
        .get() as { survived: number; total: number };
      extraction.survivalRate =
        survivalRow.total > 0 ? survivalRow.survived / survivalRow.total : 0;

      // avgCurrentConfidence (for extraction entries created within time window)
      const confRow = db
        .prepare(
          `SELECT COALESCE(AVG(confidence), 0) as avg_conf
           FROM knowledge_entries
           WHERE source_type = 'extraction' AND status = 'active'
             AND created_at > datetime('now', ?)`
        )
        .get(daysStr) as { avg_conf: number };
      extraction.avgCurrentConfidence = confRow.avg_conf;

      // citationRate — cross-reference extraction entry IDs with injection events
      const extractionIds = db
        .prepare(`SELECT id FROM knowledge_entries WHERE source_type = 'extraction'`)
        .all() as Array<{ id: string }>;

      if (extractionIds.length > 0) {
        const injectionRows = db
          .prepare(
            `SELECT injected_ids FROM knowledge_events
             WHERE event_type IN ('injection_fts', 'injection_fallback')
               AND injected_ids IS NOT NULL
               AND created_at > datetime('now', ?)`
          )
          .all(daysStr) as Array<{ injected_ids: string }>;

        const injectedSet = new Set<string>();
        for (const row of injectionRows) {
          try {
            const ids = JSON.parse(row.injected_ids) as string[];
            for (const id of ids) injectedSet.add(id);
          } catch {
            // skip malformed JSON
          }
        }

        const cited = extractionIds.filter((r) => injectedSet.has(r.id)).length;
        extraction.citationRate = cited / extractionIds.length;
      }

      // dedupSkipRate — from extraction_archaeology event metadata
      const archEvents = db
        .prepare(
          `SELECT metadata FROM knowledge_events
           WHERE event_type = 'extraction_archaeology'
             AND metadata IS NOT NULL
             AND created_at > datetime('now', ?)`
        )
        .all(daysStr) as Array<{ metadata: string }>;

      let totalDedup = 0;
      let totalExtractedFromEvents = 0;
      for (const evt of archEvents) {
        try {
          const meta = JSON.parse(evt.metadata) as {
            dedupMatchCount?: number;
            extractedCount?: number;
          };
          totalDedup += meta.dedupMatchCount ?? 0;
          totalExtractedFromEvents += meta.extractedCount ?? 0;
        } catch {
          // skip malformed JSON
        }
      }
      const dedupTotal = totalDedup + totalExtractedFromEvents;
      extraction.dedupSkipRate = dedupTotal > 0 ? totalDedup / dedupTotal : 0;
    } catch {
      // extraction_progress table may not exist yet — return zeros
    }

    return {
      injection: {
        totalEvents: total,
        ftsHitRate: total > 0 ? ftsCount / total : 0,
        fallbackRate: total > 0 ? fallbackCount / total : 0,
        emptyRate: total > 0 ? emptyCount / total : 0,
        avgInjectedCount: total > 0 ? totalInjected / total : 0,
        filterRate: totalCandidates > 0 ? 1 - totalFiltered / totalCandidates : 0,
      },
      feedback,
      extraction,
      sourceBreakdown,
    };
  }

  /**
   * Factory reset: clear all knowledge tables, then re-import seed entries.
   */
  clearAll(): { deleted: Record<string, number>; seeded: number } {
    const deleted = knowledgeDb.clearAll();
    log.info('Knowledge: cleared all tables', { deleted });

    const seeded = this.importSeeds();
    return { deleted, seeded };
  }

  /**
   * Deprecate old seed entries and re-import from the seed file.
   * Preserves all user-created entries. Old seeds become deprecated
   * (not hard-deleted) so active session refs are not broken.
   */
  reseed(): { deprecated: number; seeded: number } {
    const deprecated = knowledgeDb.deprecateSeedEntries();
    log.info('Knowledge: deprecated seed entries for reseed', { deprecated });
    const seeded = this.importSeeds();
    return { deprecated, seeded };
  }

  /**
   * Reseed only if the seed file content has changed since last import.
   * Uses a CRC32-based numeric checksum stored in knowledge_config.
   * Returns null if skipped (no change), or the reseed result.
   */
  reseedIfChanged(): { deprecated: number; seeded: number } | null {
    const seedContent = this.readSeedFile();
    if (seedContent === null) return null;

    const newChecksum = this.computeChecksum(seedContent);
    const stored = knowledgeDb.getConfig('seed_checksum');

    if (stored && stored.value === newChecksum) {
      // Even if checksum matches, reseed if any seed entries were manually deleted
      const deletedSeeds = knowledgeDb.countDeletedSeeds();
      if (deletedSeeds > 0) {
        log.info('Knowledge: found deleted seed entries, forcing reseed', { deletedSeeds });
        return this.reseed();
      }
      log.debug('Knowledge: seed file unchanged, skipping reseed', {
        checksum: newChecksum,
      });
      return null;
    }

    log.info('Knowledge: seed file changed, reseeding', {
      oldChecksum: stored?.value ?? null,
      newChecksum,
    });
    const result = this.reseed();
    return result;
  }

  /**
   * Import seed knowledge if the store is empty (first-time bootstrap).
   * Called on server startup — only inserts when zero entries exist.
   */
  seedIfEmpty(): number {
    const { totalCount } = knowledgeDb.list({ limit: 1, offset: 0 });
    if (totalCount > 0) return 0;

    log.info('Knowledge: empty store detected, importing seeds');
    return this.importSeeds();
  }

  // ── Private helpers ─────────────────────────────────────────────────────

  private importSeeds(): number {
    let seeded = 0;
    try {
      const seedContent = this.readSeedFile();
      if (seedContent === null) return 0;

      const seedData = JSON.parse(seedContent);
      if (Array.isArray(seedData)) {
        for (const seed of seedData) {
          // Deterministic ID: same seed content always gets the same ID
          const seedId = this.computeSeedId(seed.content, seed.category, seed.scope ?? 'global');
          knowledgeDb.create(seed.content, seed.category, {
            id: seedId,
            title: typeof seed.title === 'string' ? seed.title : undefined,
            scope: seed.scope,
            tags: seed.tags ?? [],
            confidence: seed.confidence ?? 0.7,
            sourceType: seed.source_type ?? 'human',
            sourceTool: seed.source_tool ?? 'manual',
            projectId: seed.project_id ?? null,
            evidence: seed.evidence ?? [],
          });
          seeded++;
        }
      }
      // Always save checksum after successful import so reseedIfChanged() can skip next time
      const checksum = this.computeChecksum(seedContent);
      knowledgeDb.setConfig('seed_checksum', checksum, 'auto');
      log.info('Knowledge: imported seed entries', { seeded, checksum });
    } catch (err) {
      log.warn('Knowledge: failed to load seed data (continuing without seeds)', { err });
    }
    return seeded;
  }

  private readSeedFile(): string | null {
    try {
      const seedPath = new URL('../data/seed-knowledge.json', import.meta.url);
      return readFileSync(seedPath, 'utf-8');
    } catch {
      return null;
    }
  }

  /**
   * Compute a numeric checksum from seed file content.
   * Uses first 8 hex chars of SHA-256 parsed as integer, fitting in REAL column.
   */
  private computeChecksum(content: string): number {
    const hex = createHash('sha256').update(content).digest('hex').slice(0, 8);
    return parseInt(hex, 16);
  }

  /**
   * Compute a deterministic UUID-like ID for a seed entry.
   * Same content+category+scope always produces the same ID.
   */
  private computeSeedId(content: string, category: string, scope: string): string {
    const hash = createHash('sha256').update(`${scope}:${category}:${content}`).digest('hex');
    // Format as UUID v5-like: 8-4-4-4-12
    return [
      hash.slice(0, 8),
      hash.slice(8, 12),
      hash.slice(12, 16),
      hash.slice(16, 20),
      hash.slice(20, 32),
    ].join('-');
  }

  // ── Session Links ──────────────────────────────────────────────────

  /**
   * Insert a session link (best-effort, never throws).
   */
  insertSessionLink(sourceSessionId: string, targetSessionId: string, linkType: string): void {
    try {
      sessionLinksDb.insertLink(sourceSessionId, targetSessionId, linkType);
      log.debug('Session link inserted', {
        source: sourceSessionId.slice(0, 12),
        target: targetSessionId.slice(0, 12),
        linkType,
      });
    } catch (err) {
      log.warn('Failed to insert session link', { err });
    }
  }

  /**
   * Get all source session IDs linked to a target session.
   */
  getLinkedSourceSessions(targetSessionId: string): string[] {
    return sessionLinksDb.getLinkedSourceSessions(targetSessionId);
  }

  /**
   * Delete all links for a session (source or target).
   */
  deleteSessionLinks(sessionId: string): number {
    return sessionLinksDb.deleteSessionLinks(sessionId);
  }

  /**
   * Get all links for a session (bidirectional, deduplicated).
   */
  getSessionLinks(sessionId: string): Array<{
    linkedSessionId: string;
    linkType: string;
    direction: 'outgoing' | 'incoming';
    createdAt: string;
    summary: string | null;
  }> {
    return sessionLinksDb.getSessionLinks(sessionId);
  }

  /**
   * Delete the bidirectional link between two sessions.
   */
  deleteLinkBetween(sessionId1: string, sessionId2: string): number {
    return sessionLinksDb.deleteLinkBetween(sessionId1, sessionId2);
  }

  /**
   * Get link counts for multiple session IDs.
   */
  getLinkCounts(sessionIds: string[]): Map<string, number> {
    return sessionLinksDb.getLinkCounts(sessionIds);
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
