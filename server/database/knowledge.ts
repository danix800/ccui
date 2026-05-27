import { randomUUID } from 'crypto';

import { db, getFtsTokenizer } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

// ============================================================================
// Types
// ============================================================================

export type KnowledgeScope =
  | 'global'
  | `project:${string}`
  | `branch:${string}`
  | `session:${string}`;
export type KnowledgeCategory = 'pattern' | 'decision' | 'gotcha' | 'preference' | 'fact';
export type KnowledgeStatus = 'active' | 'deprecated' | 'contested' | 'deleted';
export type KnowledgeSourceType = 'session' | 'human' | 'extraction' | 'seed' | 'consolidation';

export interface KnowledgeEntryRow {
  id: string;
  content: string;
  title: string;
  scope: string;
  project_id: string | null;
  branch: string | null;
  category: string;
  tags: string | null; // JSON array
  confidence: number;
  source_type: string;
  source_id: string | null;
  source_tool: string | null;
  evidence: string | null; // JSON array
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
  use_count: number;
  supersedes: string | null; // JSON array
  status: string;
  injection_count: number;
  drop_count: number;
  last_injected_at: string | null;
  feedback_positive: number;
  feedback_negative: number;
}

export interface ExtractionProgress {
  session_id: string;
  project_name: string;
  processed_up_to: number;
  total_messages: number;
  last_processed_at: string;
  extracted_count: number;
  skipped_count: number;
}

export interface KnowledgeEntry {
  id: string;
  content: string;
  title: string;
  scope: KnowledgeScope;
  projectId: string | null;
  branch: string | null;
  category: KnowledgeCategory;
  tags: string[];
  confidence: number;
  sourceType: KnowledgeSourceType;
  sourceId: string | null;
  sourceTool: string | null;
  evidence: string[];
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
  useCount: number;
  supersedes: string[];
  status: KnowledgeStatus;
  score?: number; // FTS relevance score (only present in search results)
  injectionCount: number;
  dropCount: number;
  lastInjectedAt: string | null;
  feedbackPositive: number;
  feedbackNegative: number;
}

export interface CreateKnowledgeOptions {
  id?: string;
  title?: string;
  scope?: KnowledgeScope;
  projectId?: string | null;
  branch?: string | null;
  tags?: string[];
  confidence?: number;
  sourceType?: KnowledgeSourceType;
  sourceId?: string | null;
  sourceTool?: string | null;
  evidence?: string[];
  supersedes?: string[];
}

export interface UpdateKnowledgeOptions {
  content?: string;
  title?: string;
  category?: KnowledgeCategory;
  scope?: KnowledgeScope;
  projectId?: string | null;
  branch?: string | null;
  tags?: string[];
  confidence?: number;
  evidence?: string[];
  status?: KnowledgeStatus;
  supersedes?: string[];
}

export interface QueryKnowledgeOptions {
  query?: string;
  /** Raw FTS5 query — bypasses jieba_query/simple_query, supports native OR syntax. */
  rawFtsQuery?: string;
  scope?: string | null;
  scopes?: string[];
  projectId?: string | null;
  category?: KnowledgeCategory | null;
  categories?: KnowledgeCategory[];
  tags?: string[];
  minConfidence?: number;
  limit?: number;
  includeDeprecated?: boolean;
}

export interface ListKnowledgeOptions {
  scope?: string | null;
  category?: KnowledgeCategory | null;
  status?: KnowledgeStatus | null;
  sourceType?: string | null;
  sortBy?: 'updated_at' | 'confidence' | 'use_count' | 'injection_count' | 'drop_count';
  limit?: number;
  offset?: number;
  includeDeprecated?: boolean;
}

export type KnowledgeEventType =
  | 'injection_fts'
  | 'injection_fallback'
  | 'injection_empty'
  | 'extraction_auto'
  | 'extraction_archaeology'
  | 'feedback_relevance'
  | 'feedback_quality'
  | 'potential_duplicate'
  // Knowledge hygiene events
  | 'auto_merge'
  | 'auto_conflict'
  | 'normalization'
  | 'consolidation';

export interface RecordEventOptions {
  eventType: KnowledgeEventType;
  sessionId?: string;
  projectPath?: string;
  // Injection fields
  keywords?: string[];
  ftsQuery?: string;
  candidatesCount?: number;
  filteredCount?: number;
  injectedCount?: number;
  injectedIds?: string[];
  // Extraction fields
  entryId?: string;
  extractionMethod?: string;
  dedupMatchedId?: string;
  // Feedback fields
  ratingType?: 'relevance' | 'quality';
  rating?: 'positive' | 'negative';
  feedbackSource?: 'human' | 'agent';
  // Generic
  metadata?: Record<string, unknown>;
}

// ============================================================================
// Row → Domain conversion
// ============================================================================

function rowToEntry(row: KnowledgeEntryRow & { fts_rank?: number }): KnowledgeEntry {
  const entry: KnowledgeEntry = {
    id: row.id,
    content: row.content,
    title: row.title ?? '',
    scope: row.scope as KnowledgeScope,
    projectId: row.project_id,
    branch: row.branch,
    category: row.category as KnowledgeCategory,
    tags: row.tags ? (JSON.parse(row.tags) as string[]) : [],
    confidence: row.confidence,
    sourceType: row.source_type as KnowledgeSourceType,
    sourceId: row.source_id,
    sourceTool: row.source_tool,
    evidence: row.evidence ? (JSON.parse(row.evidence) as string[]) : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastUsedAt: row.last_used_at,
    useCount: row.use_count,
    supersedes: row.supersedes ? (JSON.parse(row.supersedes) as string[]) : [],
    status: row.status as KnowledgeStatus,
    injectionCount: row.injection_count ?? 0,
    dropCount: row.drop_count ?? 0,
    lastInjectedAt: row.last_injected_at ?? null,
    feedbackPositive: row.feedback_positive ?? 0,
    feedbackNegative: row.feedback_negative ?? 0,
  };
  // FTS rank is negative (closer to 0 = more relevant); convert to positive score
  if (row.fts_rank != null) {
    entry.score = -row.fts_rank;
  }
  return entry;
}

// ============================================================================
// FTS query builder (adapts to active tokenizer)
// ============================================================================

interface FtsQueryResult {
  /** The value to bind as the MATCH parameter */
  ftsParam: string;
  /** SQL MATCH expression: 'MATCH ?' or 'MATCH simple_query(?)' */
  matchExpr: string;
  /** If true, skip FTS and use LIKE instead */
  useLike: boolean;
}

function buildFtsQuery(input: string): FtsQueryResult {
  const tokenizer = getFtsTokenizer();

  if (tokenizer === 'simple') {
    // jieba_query() does word-level segmentation for more precise matching
    return { ftsParam: input, matchExpr: 'MATCH jieba_query(?)', useLike: false };
  }

  // trigram tokenizer requires at least 3 chars for a match
  const escaped = input.replace(/"/g, '""');
  if (escaped.length < 3) {
    return { ftsParam: '', matchExpr: '', useLike: true };
  }
  return { ftsParam: `"${escaped}"`, matchExpr: 'MATCH ?', useLike: false };
}

// ============================================================================
// Scope / Category clause helpers
// ============================================================================

function buildScopeClause(
  scope: string | null | undefined,
  scopes: string[] | undefined,
  alias: string = 'ke'
): { sql: string; params: string[] } {
  if (scopes && scopes.length > 0) {
    const placeholders = scopes.map(() => '?').join(', ');
    return { sql: ` AND ${alias}.scope IN (${placeholders})`, params: [...scopes] };
  }
  if (scope) {
    if (scope === 'global') {
      return { sql: ` AND ${alias}.scope = 'global'`, params: [] };
    }
    return { sql: ` AND (${alias}.scope = ? OR ${alias}.scope = 'global')`, params: [scope] };
  }
  return { sql: '', params: [] };
}

function buildCategoryClause(
  category: KnowledgeCategory | null | undefined,
  categories: KnowledgeCategory[] | undefined,
  alias: string = 'ke'
): { sql: string; params: string[] } {
  if (categories && categories.length > 0) {
    const placeholders = categories.map(() => '?').join(', ');
    return { sql: ` AND ${alias}.category IN (${placeholders})`, params: [...categories] };
  }
  if (category) {
    return { sql: ` AND ${alias}.category = ?`, params: [category] };
  }
  return { sql: '', params: [] };
}

// ============================================================================
// Database operations
// ============================================================================

const knowledgeDb = {
  // Create a new knowledge entry
  create: (
    content: string,
    category: KnowledgeCategory,
    options: CreateKnowledgeOptions = {}
  ): KnowledgeEntry => {
    const {
      id: providedId,
      title = '',
      scope = 'global',
      projectId = null,
      branch = null,
      tags = [],
      confidence = 0.7,
      sourceType = 'session',
      sourceId = null,
      sourceTool = null,
      evidence = [],
      supersedes = [],
    } = options;

    const id = providedId ?? randomUUID();

    db.prepare(
      `
      INSERT INTO knowledge_entries (
        id, content, title, scope, project_id, branch, category, tags,
        confidence, source_type, source_id, source_tool, evidence, supersedes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        content = excluded.content,
        title = excluded.title,
        scope = excluded.scope,
        project_id = excluded.project_id,
        branch = excluded.branch,
        category = excluded.category,
        tags = excluded.tags,
        confidence = excluded.confidence,
        source_type = excluded.source_type,
        source_id = excluded.source_id,
        source_tool = excluded.source_tool,
        evidence = excluded.evidence,
        supersedes = excluded.supersedes,
        status = 'active',
        updated_at = datetime('now')
    `
    ).run(
      id,
      content,
      title,
      scope,
      projectId,
      branch,
      category,
      JSON.stringify(tags),
      confidence,
      sourceType,
      sourceId,
      sourceTool,
      JSON.stringify(evidence),
      JSON.stringify(supersedes)
    );

    // FTS is kept in sync by the knowledge_ai trigger

    const row = db
      .prepare('SELECT * FROM knowledge_entries WHERE id = ?')
      .get(id) as KnowledgeEntryRow;
    return rowToEntry(row);
  },

  // Get entry by ID
  getById: (id: string): KnowledgeEntry | null => {
    const row = db.prepare('SELECT * FROM knowledge_entries WHERE id = ?').get(id) as
      | KnowledgeEntryRow
      | undefined;
    return row ? rowToEntry(row) : null;
  },

  // Get multiple entries by IDs, supporting 8-char prefix matching
  getByIds: (ids: string[], includeDeprecated: boolean = false): KnowledgeEntry[] => {
    if (ids.length === 0) return [];
    const conditions = ids.map((id) => (id.length < 36 ? `id LIKE ? || '%'` : `id = ?`));
    let sql = `SELECT * FROM knowledge_entries WHERE (${conditions.join(' OR ')})`;
    if (!includeDeprecated) {
      sql += ` AND status NOT IN ('deprecated', 'deleted')`;
    }
    // When includeDeprecated=true, return ALL statuses (including deleted)
    // so callers can check current status of referenced entries
    const rows = db.prepare(sql).all(...ids) as KnowledgeEntryRow[];
    return rows.map(rowToEntry);
  },

  // Update entry
  update: (id: string, options: UpdateKnowledgeOptions): boolean => {
    const sets: string[] = ['updated_at = CURRENT_TIMESTAMP'];
    const params: (string | number | null)[] = [];

    if (options.content !== undefined) {
      sets.push('content = ?');
      params.push(options.content);
    }
    if (options.title !== undefined) {
      sets.push('title = ?');
      params.push(options.title);
    }
    if (options.category !== undefined) {
      sets.push('category = ?');
      params.push(options.category);
    }
    if (options.scope !== undefined) {
      sets.push('scope = ?');
      params.push(options.scope);
    }
    if (options.projectId !== undefined) {
      sets.push('project_id = ?');
      params.push(options.projectId);
    }
    if (options.branch !== undefined) {
      sets.push('branch = ?');
      params.push(options.branch);
    }
    if (options.tags !== undefined) {
      sets.push('tags = ?');
      params.push(JSON.stringify(options.tags));
    }
    if (options.confidence !== undefined) {
      sets.push('confidence = ?');
      params.push(options.confidence);
    }
    if (options.evidence !== undefined) {
      sets.push('evidence = ?');
      params.push(JSON.stringify(options.evidence));
    }
    if (options.status !== undefined) {
      sets.push('status = ?');
      params.push(options.status);
    }
    if (options.supersedes !== undefined) {
      sets.push('supersedes = ?');
      params.push(JSON.stringify(options.supersedes));
    }

    if (sets.length === 1) return false; // only updated_at, nothing to do

    params.push(id);
    const result = db
      .prepare(`UPDATE knowledge_entries SET ${sets.join(', ')} WHERE id = ?`)
      .run(...params) as { changes: number };

    // FTS is kept in sync by the knowledge_au trigger

    return result.changes > 0;
  },

  // Soft-delete entry (mark as deleted, keep data for grace period)
  delete: (id: string): boolean => {
    const result = db
      .prepare(
        `UPDATE knowledge_entries SET status = 'deleted', updated_at = datetime('now') WHERE id = ?`
      )
      .run(id) as { changes: number };
    return result.changes > 0;
  },

  // Hard-delete entry (permanent removal, for lifecycle cleanup only)
  hardDelete: (id: string): boolean => {
    // FTS is kept in sync by the knowledge_ad trigger
    const result = db.prepare('DELETE FROM knowledge_entries WHERE id = ?').run(id) as {
      changes: number;
    };
    return result.changes > 0;
  },

  // Clear all knowledge data (factory reset)
  clearAll: (): Record<string, number> => {
    const counts: Record<string, number> = {};
    const transaction = db.transaction(() => {
      // Order matters: delete referencing tables first
      counts.feedback = (
        db.prepare('DELETE FROM knowledge_feedback').run() as { changes: number }
      ).changes;
      counts.sessionRefs = (
        db.prepare('DELETE FROM session_knowledge_refs').run() as { changes: number }
      ).changes;
      counts.events = (
        db.prepare('DELETE FROM knowledge_events').run() as { changes: number }
      ).changes;
      counts.config = (
        db.prepare('DELETE FROM knowledge_config').run() as { changes: number }
      ).changes;
      counts.extractionProgress = (
        db.prepare('DELETE FROM extraction_progress').run() as { changes: number }
      ).changes;
      counts.metricsSnapshots = (
        db.prepare('DELETE FROM knowledge_metrics_snapshots').run() as { changes: number }
      ).changes;
      // Entries last — FTS5 triggers auto-sync the knowledge_fts table
      counts.entries = (
        db.prepare('DELETE FROM knowledge_entries').run() as { changes: number }
      ).changes;
    });
    transaction();
    return counts;
  },

  // Deprecate seed entries (soft-delete: mark as deprecated, preserve refs)
  deprecateSeedEntries: (): number => {
    const result = db
      .prepare(
        `UPDATE knowledge_entries
         SET status = 'deprecated', updated_at = datetime('now')
         WHERE source_type = 'seed' AND status IN ('active', 'contested')`
      )
      .run() as { changes: number };
    return result.changes;
  },

  // Count seed entries that were manually deleted (for startup reseed check)
  countDeletedSeeds: (): number => {
    const row = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM knowledge_entries
         WHERE source_type = 'seed' AND status = 'deleted'`
      )
      .get() as { cnt: number };
    return row.cnt;
  },

  // Increment use_count and update last_used_at
  incrementUseCount: (id: string): void => {
    db.prepare(
      `
      UPDATE knowledge_entries
      SET use_count = use_count + 1, last_used_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `
    ).run(id);
  },

  /**
   * Batch increment use_count and update last_used_at for multiple entries.
   * Used when agent reads full content via get_knowledge (batch-get).
   */
  incrementUseCountBatch: (ids: string[]): void => {
    if (ids.length === 0) return;
    const placeholders = ids.map(() => '?').join(', ');
    db.prepare(
      `UPDATE knowledge_entries
       SET use_count = use_count + 1, last_used_at = CURRENT_TIMESTAMP
       WHERE id IN (${placeholders})`
    ).run(...ids);
  },

  /**
   * Increment injection_count and set last_injected_at for multiple entries.
   */
  incrementInjectionCounts: (ids: string[]): void => {
    if (ids.length === 0) return;
    const placeholders = ids.map(() => '?').join(', ');
    db.prepare(
      `UPDATE knowledge_entries
       SET injection_count = injection_count + 1, last_injected_at = CURRENT_TIMESTAMP
       WHERE id IN (${placeholders})`
    ).run(...ids);
  },

  /**
   * Increment drop_count for multiple entries.
   */
  incrementDropCounts: (ids: string[]): void => {
    if (ids.length === 0) return;
    const placeholders = ids.map(() => '?').join(', ');
    db.prepare(
      `UPDATE knowledge_entries
       SET drop_count = drop_count + 1
       WHERE id IN (${placeholders})`
    ).run(...ids);
  },

  /**
   * Increment feedback_positive or feedback_negative for an entry.
   */
  incrementFeedback: (id: string, isPositive: boolean): void => {
    const col = isPositive ? 'feedback_positive' : 'feedback_negative';
    db.prepare(`UPDATE knowledge_entries SET ${col} = ${col} + 1 WHERE id = ?`).run(id);
  },

  // Update status (supersede / deprecate / contest)
  updateStatus: (id: string, status: KnowledgeStatus, supersedesIds: string[] = []): boolean => {
    const params: (string | null)[] = [status, id];
    let query = 'UPDATE knowledge_entries SET status = ?, updated_at = CURRENT_TIMESTAMP';

    if (supersedesIds.length > 0) {
      query += ', supersedes = ?';
      params.splice(1, 0, JSON.stringify(supersedesIds));
    }

    query += ' WHERE id = ?';
    const result = db.prepare(query).run(...params) as { changes: number };
    return result.changes > 0;
  },

  // Append a supersedes relationship (merge winner absorbs loser)
  appendSupersedes: (winnerId: string, loserId: string): void => {
    const row = db
      .prepare('SELECT supersedes FROM knowledge_entries WHERE id = ?')
      .get(winnerId) as { supersedes: string | null } | undefined;
    const existing: string[] = row?.supersedes ? (JSON.parse(row.supersedes) as string[]) : [];
    if (!existing.includes(loserId)) {
      existing.push(loserId);
      db.prepare(
        `UPDATE knowledge_entries SET supersedes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
      ).run(JSON.stringify(existing), winnerId);
    }
  },

  // Get all active non-seed entries for hygiene scans
  getActiveNonSeedEntries: (): Array<{
    id: string;
    content: string;
    scope: string;
    category: string;
    confidence: number;
  }> => {
    return db
      .prepare(
        `SELECT id, content, scope, category, confidence
       FROM knowledge_entries
       WHERE status = 'active' AND source_type != 'seed'
       ORDER BY scope, category, confidence DESC`
      )
      .all() as Array<{
      id: string;
      content: string;
      scope: string;
      category: string;
      confidence: number;
    }>;
  },

  // Full-text search with scope/category filters
  search: (options: QueryKnowledgeOptions): KnowledgeEntry[] => {
    const {
      query = '',
      rawFtsQuery,
      scope = null,
      scopes,
      projectId = null,
      category = null,
      categories,
      tags = [],
      minConfidence = 0.3,
      limit = 20,
      includeDeprecated = false,
    } = options;

    // Raw FTS5 query — supports native OR syntax, bypasses jieba_query/simple_query
    if (rawFtsQuery) {
      // Note: confidence filter is NOT applied here — callers do post-filtering
      // so that BM25 ranking is stable regardless of min_confidence threshold.
      let sql = `
        SELECT ke.*, knowledge_fts.rank AS fts_rank FROM knowledge_entries ke
        JOIN knowledge_fts ON knowledge_fts.rowid = ke.rowid
        WHERE knowledge_fts MATCH ?
      `;
      const params: (string | number)[] = [rawFtsQuery];

      if (!includeDeprecated) {
        sql += " AND ke.status NOT IN ('deprecated', 'deleted')";
      } else {
        sql += " AND ke.status != 'deleted'";
      }

      const scopeClause = buildScopeClause(scope, scopes, 'ke');
      sql += scopeClause.sql;
      params.push(...scopeClause.params);

      if (projectId) {
        sql += ' AND (ke.project_id = ? OR ke.project_id IS NULL)';
        params.push(projectId);
      }

      const catClause = buildCategoryClause(category, categories, 'ke');
      sql += catClause.sql;
      params.push(...catClause.params);

      sql += ` ORDER BY knowledge_fts.rank, ke.confidence DESC, ke.updated_at DESC LIMIT ?`;
      params.push(limit);

      try {
        const rows = db.prepare(sql).all(...params) as (KnowledgeEntryRow & { fts_rank: number })[];
        return rows.map(rowToEntry);
      } catch {
        return [];
      }
    }

    if (query) {
      // Build tokenizer-appropriate FTS query
      const sanitized = query
        .replace(/['"*()^{}[\]]/g, ' ')
        .replace(/(^|\s)-/g, '$1')
        .trim();
      const { ftsParam, matchExpr, useLike } = buildFtsQuery(sanitized);

      if (useLike) {
        // Trigram tokenizer can't handle short queries — fall back to LIKE
        let sql = `
          SELECT ke.* FROM knowledge_entries ke
          WHERE ke.content LIKE ?
            AND ke.confidence >= ?
        `;
        const likeParams: (string | number)[] = [`%${sanitized}%`, minConfidence];

        if (!includeDeprecated) {
          sql += " AND ke.status NOT IN ('deprecated', 'deleted')";
        } else {
          sql += " AND ke.status != 'deleted'";
        }

        const likeScopeClause = buildScopeClause(scope, scopes, 'ke');
        sql += likeScopeClause.sql;
        likeParams.push(...likeScopeClause.params);

        if (projectId) {
          sql += ' AND (ke.project_id = ? OR ke.project_id IS NULL)';
          likeParams.push(projectId);
        }

        const likeCatClause = buildCategoryClause(category, categories, 'ke');
        sql += likeCatClause.sql;
        likeParams.push(...likeCatClause.params);

        sql += ` ORDER BY ke.confidence DESC, ke.updated_at DESC LIMIT ?`;
        likeParams.push(limit);

        const rows = db.prepare(sql).all(...likeParams) as KnowledgeEntryRow[];
        const entries = rows.map(rowToEntry);
        if (tags.length > 0) {
          return entries.filter((e) => tags.some((t) => e.tags.includes(t)));
        }
        return entries;
      }

      const ftsParams: (string | number)[] = [ftsParam];

      let sql = `
        SELECT ke.*, knowledge_fts.rank AS fts_rank FROM knowledge_entries ke
        JOIN knowledge_fts ON knowledge_fts.rowid = ke.rowid
        WHERE knowledge_fts ${matchExpr}
          AND ke.confidence >= ?
      `;
      ftsParams.push(minConfidence);

      if (!includeDeprecated) {
        sql += " AND ke.status NOT IN ('deprecated', 'deleted')";
      } else {
        sql += " AND ke.status != 'deleted'";
      }

      const ftsScopeClause = buildScopeClause(scope, scopes, 'ke');
      sql += ftsScopeClause.sql;
      ftsParams.push(...ftsScopeClause.params);

      if (projectId) {
        sql += ' AND (ke.project_id = ? OR ke.project_id IS NULL)';
        ftsParams.push(projectId);
      }

      const ftsCatClause = buildCategoryClause(category, categories, 'ke');
      sql += ftsCatClause.sql;
      ftsParams.push(...ftsCatClause.params);

      sql += ` ORDER BY knowledge_fts.rank, ke.confidence DESC, ke.updated_at DESC LIMIT ?`;
      ftsParams.push(limit);

      let rows: KnowledgeEntryRow[];
      try {
        rows = db.prepare(sql).all(...ftsParams) as KnowledgeEntryRow[];
      } catch {
        // FTS5 MATCH may throw on malformed query syntax — return empty
        return [];
      }
      const entries = rows.map(rowToEntry);

      // Filter by tags if specified
      if (tags.length > 0) {
        return entries.filter((e) => tags.some((t) => e.tags.includes(t)));
      }
      return entries;
    } else {
      // Structured query without FTS
      return knowledgeDb.list({
        scope,
        category: category ?? null,
        sortBy: 'updated_at',
        limit,
      }).entries;
    }
  },

  /**
   * Get document frequencies for a list of terms.
   * Returns how many active entries contain each term (via FTS match).
   */
  getDocFrequencies: (terms: string[]): Map<string, number> => {
    const result = new Map<string, number>();
    const stmt = db.prepare(`
      SELECT COUNT(*) as cnt FROM knowledge_entries ke
      JOIN knowledge_fts ON knowledge_fts.rowid = ke.rowid
      WHERE knowledge_fts MATCH ?
        AND ke.status NOT IN ('deprecated', 'deleted')
    `);
    for (const term of terms) {
      try {
        const row = stmt.get(term) as { cnt: number } | undefined;
        result.set(term, row?.cnt ?? 0);
      } catch {
        // FTS match can fail on special characters — treat as 0
        result.set(term, 0);
      }
    }
    return result;
  },

  // List with pagination (no FTS)
  list: (options: ListKnowledgeOptions): { entries: KnowledgeEntry[]; totalCount: number } => {
    const {
      scope = null,
      category = null,
      status = null,
      sourceType = null,
      sortBy = 'updated_at',
      limit = 20,
      offset = 0,
      includeDeprecated = false,
    } = options;

    let whereSql = ' WHERE 1=1';
    const whereParams: (string | number)[] = [];

    if (status) {
      // Explicit status filter takes precedence
      whereSql += ' AND status = ?';
      whereParams.push(status);
    } else if (!includeDeprecated) {
      whereSql += " AND status NOT IN ('deprecated', 'deleted')";
    } else {
      whereSql += " AND status != 'deleted'";
    }

    if (scope) {
      whereSql += ' AND scope = ?';
      whereParams.push(scope);
    }
    if (category) {
      whereSql += ' AND category = ?';
      whereParams.push(category);
    }
    if (sourceType) {
      whereSql += ' AND source_type = ?';
      whereParams.push(sourceType);
    }

    const countRow = db
      .prepare(`SELECT COUNT(*) as cnt FROM knowledge_entries${whereSql}`)
      .get(...whereParams) as { cnt: number };

    const orderCol = [
      'updated_at',
      'confidence',
      'use_count',
      'injection_count',
      'drop_count',
    ].includes(sortBy)
      ? sortBy
      : 'updated_at';
    const dataSql = `SELECT * FROM knowledge_entries${whereSql} ORDER BY ${orderCol} DESC LIMIT ? OFFSET ?`;
    const rows = db.prepare(dataSql).all(...whereParams, limit, offset) as KnowledgeEntryRow[];

    return { entries: rows.map(rowToEntry), totalCount: countRow.cnt };
  },

  // Find similar entries via FTS (for dedup check at write time)
  findSimilar: (content: string, scope: string, category: string, limit = 3): KnowledgeEntry[] => {
    // Use first ~100 chars of content as query to avoid FTS syntax issues.
    const queryText = content
      .slice(0, 100)
      .replace(/['"*()^{}[\]]/g, ' ')
      .replace(/(^|\s)-/g, '$1')
      .trim();
    if (!queryText) return [];

    const { ftsParam, matchExpr, useLike } = buildFtsQuery(queryText);

    if (useLike) {
      // Short query fallback for trigram
      const rows = db
        .prepare(
          `
        SELECT ke.* FROM knowledge_entries ke
        WHERE ke.content LIKE ?
          AND ke.scope = ?
          AND ke.category = ?
          AND ke.status = 'active'
        LIMIT ?
      `
        )
        .all(`%${queryText}%`, scope, category, limit) as KnowledgeEntryRow[];
      return rows.map(rowToEntry);
    }

    try {
      const rows = db
        .prepare(
          `
        SELECT ke.* FROM knowledge_entries ke
        JOIN knowledge_fts ON knowledge_fts.rowid = ke.rowid
        WHERE knowledge_fts ${matchExpr}
          AND ke.scope = ?
          AND ke.category = ?
          AND ke.status = 'active'
        ORDER BY knowledge_fts.rank
        LIMIT ?
      `
        )
        .all(ftsParam, scope, category, limit) as KnowledgeEntryRow[];
      return rows.map(rowToEntry);
    } catch {
      // FTS query may fail if content has special chars — return empty
      return [];
    }
  },

  // Find entries with similar titles via FTS (for duplicate warning at write time)
  findByTitle: (title: string, scope: string, excludeId?: string, limit = 5): KnowledgeEntry[] => {
    const queryText = title
      .replace(/['"*()^{}[\]]/g, ' ')
      .replace(/(^|\s)-/g, '$1')
      .trim();
    if (!queryText || queryText.length < 3) return [];

    const { ftsParam, matchExpr, useLike } = buildFtsQuery(queryText);

    const excludeClause = excludeId ? 'AND ke.id != ?' : '';
    const baseParams = excludeId ? [scope, excludeId, limit] : [scope, limit];

    if (useLike) {
      const rows = db
        .prepare(
          `
        SELECT ke.* FROM knowledge_entries ke
        WHERE ke.title LIKE ?
          AND ke.scope = ?
          ${excludeClause}
          AND ke.status = 'active'
        LIMIT ?
      `
        )
        .all(`%${queryText}%`, ...baseParams) as KnowledgeEntryRow[];
      return rows.map(rowToEntry);
    }

    try {
      const rows = db
        .prepare(
          `
        SELECT ke.*, knowledge_fts.rank AS fts_rank
        FROM knowledge_entries ke
        JOIN knowledge_fts ON knowledge_fts.rowid = ke.rowid
        WHERE knowledge_fts.title ${matchExpr}
          AND ke.scope = ?
          ${excludeClause}
          AND ke.status = 'active'
        ORDER BY knowledge_fts.rank
        LIMIT ?
      `
        )
        .all(ftsParam, ...baseParams) as (KnowledgeEntryRow & { fts_rank?: number })[];
      return rows.map(rowToEntry);
    } catch {
      return [];
    }
  },

  // Adjust confidence by delta, capped at max
  reinforceConfidence: (id: string, delta: number, cap: number = 0.95): boolean => {
    const result = db
      .prepare(
        `
      UPDATE knowledge_entries
      SET confidence = MIN(?, confidence + ?), updated_at = datetime('now')
      WHERE id = ? AND status = 'active'
    `
      )
      .run(cap, delta, id) as { changes: number };
    return result.changes > 0;
  },

  // Decay confidence for entries not used in the last 24h.
  // Runs once per day (midnight cleanup). -0.01 per run, floor 0.1.
  decayStaleEntries: (
    daysThreshold: number = 1,
    decayAmount: number = 0.01,
    floor: number = 0.1
  ): number => {
    const result = db
      .prepare(
        `
      UPDATE knowledge_entries
      SET confidence = MAX(?, confidence - ?), updated_at = datetime('now')
      WHERE status = 'active'
        AND source_type != 'seed'
        AND COALESCE(last_used_at, created_at) < datetime('now', '-' || ? || ' days')
        AND confidence > ?
    `
      )
      .run(floor, decayAmount, daysThreshold, floor) as { changes: number };
    return result.changes;
  },

  // Deprecate low-confidence stale entries
  deprecateLowConfidence: (
    confidenceThreshold: number = 0.3,
    daysThreshold: number = 30
  ): number => {
    const result = db
      .prepare(
        `
      UPDATE knowledge_entries
      SET status = 'deprecated', updated_at = datetime('now')
      WHERE status = 'active'
        AND source_type != 'seed'
        AND confidence < ?
        AND COALESCE(last_used_at, created_at) < datetime('now', '-' || ? || ' days')
    `
      )
      .run(confidenceThreshold, daysThreshold) as { changes: number };
    return result.changes;
  },

  // Resolve contested entries: if one has significantly higher confidence, keep it and deprecate the other.
  // Only resolves entries that have been contested for at least `daysThreshold` days.
  resolveContestedEntries: (confidenceGap: number = 0.3, daysThreshold: number = 7): number => {
    // Find all contested entries that are old enough
    const contested = db
      .prepare(
        `
      SELECT id, content, confidence, category, tags, updated_at
      FROM knowledge_entries
      WHERE status = 'contested'
        AND updated_at < datetime('now', '-' || ? || ' days')
      ORDER BY category, confidence DESC
    `
      )
      .all(daysThreshold) as Array<{
      id: string;
      content: string;
      confidence: number;
      category: string;
      tags: string;
      updated_at: string;
    }>;

    if (contested.length === 0) return 0;

    // Group by category+tags overlap to find related contested pairs
    let resolved = 0;
    const processed = new Set<string>();

    for (const entry of contested) {
      if (processed.has(entry.id)) continue;

      // Find other contested entries in the same category
      const peers = contested.filter(
        (e) => e.id !== entry.id && !processed.has(e.id) && e.category === entry.category
      );

      for (const peer of peers) {
        const gap = Math.abs(entry.confidence - peer.confidence);
        if (gap >= confidenceGap) {
          // Deprecate the lower-confidence one
          const loserId = entry.confidence >= peer.confidence ? peer.id : entry.id;
          const winnerId = entry.confidence >= peer.confidence ? entry.id : peer.id;
          db.prepare(
            `UPDATE knowledge_entries SET status = 'deprecated', updated_at = datetime('now') WHERE id = ?`
          ).run(loserId);
          // Restore winner to active
          db.prepare(
            `UPDATE knowledge_entries SET status = 'active', updated_at = datetime('now') WHERE id = ?`
          ).run(winnerId);
          processed.add(loserId);
          processed.add(winnerId);
          resolved++;
          break;
        }
      }
    }
    return resolved;
  },

  // Purge old soft-deleted entries (hard-delete after grace period, skip if active session refs)
  purgeOldEntries: (
    deprecatedDays: number = 90,
    deletedDays: number = 30
  ): { deprecated: number; deleted: number } => {
    const purge = db.transaction(() => {
      // Purge deprecated entries older than deprecatedDays with no active session refs
      const dep = db
        .prepare(
          `
        DELETE FROM knowledge_entries
        WHERE status = 'deprecated'
          AND updated_at < datetime('now', '-' || ? || ' days')
          AND id NOT IN (SELECT entry_id FROM session_knowledge_refs WHERE cleared_at IS NULL)
      `
        )
        .run(deprecatedDays) as { changes: number };

      // Purge deleted entries older than deletedDays with no active session refs
      const del = db
        .prepare(
          `
        DELETE FROM knowledge_entries
        WHERE status = 'deleted'
          AND updated_at < datetime('now', '-' || ? || ' days')
          AND id NOT IN (SELECT entry_id FROM session_knowledge_refs WHERE cleared_at IS NULL)
      `
        )
        .run(deletedDays) as { changes: number };

      return { deprecated: dep.changes, deleted: del.changes };
    });
    return purge();
  },

  // Count entries by source_id (to check if a session already saved knowledge)
  countBySourceId: (sourceId: string): number => {
    const row = db
      .prepare(`SELECT COUNT(*) as cnt FROM knowledge_entries WHERE source_id = ?`)
      .get(sourceId) as { cnt: number };
    return row.cnt;
  },

  // Get aggregate stats for knowledge entries
  stats: (): {
    total: number;
    byScope: Record<string, number>;
    byCategory: Record<string, number>;
    byStatus: Record<string, number>;
  } => {
    const totalRow = db
      .prepare(`SELECT COUNT(*) as cnt FROM knowledge_entries WHERE status != 'deleted'`)
      .get() as { cnt: number };

    const scopeRows = db
      .prepare(
        `SELECT scope, COUNT(*) as cnt FROM knowledge_entries WHERE status != 'deleted' GROUP BY scope`
      )
      .all() as { scope: string; cnt: number }[];

    const categoryRows = db
      .prepare(
        `SELECT category, COUNT(*) as cnt FROM knowledge_entries WHERE status != 'deleted' GROUP BY category`
      )
      .all() as { category: string; cnt: number }[];

    const statusRows = db
      .prepare(
        `SELECT status, COUNT(*) as cnt FROM knowledge_entries WHERE status != 'deleted' GROUP BY status`
      )
      .all() as { status: string; cnt: number }[];

    const toRecord = (rows: { cnt: number }[], key: string): Record<string, number> => {
      const result: Record<string, number> = {};
      for (const row of rows) {
        result[(row as Record<string, unknown>)[key] as string] = row.cnt;
      }
      return result;
    };

    return {
      total: totalRow.cnt,
      byScope: toRecord(scopeRows, 'scope'),
      byCategory: toRecord(categoryRows, 'category'),
      byStatus: toRecord(statusRows, 'status'),
    };
  },

  // Get detailed metrics for observability
  metrics: (
    days: number = 7
  ): {
    inventory: {
      total: number;
      byStatus: Record<string, number>;
      byCategory: Record<string, number>;
      bySourceType: Record<string, number>;
      byScope: Record<string, number>;
      confidenceHistogram: Record<string, number>;
    };
    activity: {
      recentCreated: number;
      recentUpdated: number;
      recentUsed: number;
      staleCount: number;
      topEntries: { id: string; content: string; useCount: number; confidence: number }[];
    };
    lifecycle: {
      avgConfidence: number;
      contestedCount: number;
      autoExtractedCount: number;
      manualCount: number;
    };
    hygiene: {
      consolidationCount: number;
      mergesLast24h: number;
      conflictsLast24h: number;
      normalizationsLast24h: number;
    };
  } => {
    const daysStr = String(days);

    // --- Inventory ---
    const totalRow = db
      .prepare(`SELECT COUNT(*) as cnt FROM knowledge_entries WHERE status != 'deleted'`)
      .get() as { cnt: number };
    const statusRows = db
      .prepare(`SELECT status, COUNT(*) as cnt FROM knowledge_entries GROUP BY status`)
      .all() as { status: string; cnt: number }[];
    const categoryRows = db
      .prepare(
        `SELECT category, COUNT(*) as cnt FROM knowledge_entries WHERE status != 'deleted' GROUP BY category`
      )
      .all() as { category: string; cnt: number }[];
    const sourceTypeRows = db
      .prepare(
        `SELECT source_type, COUNT(*) as cnt FROM knowledge_entries WHERE status != 'deleted' GROUP BY source_type`
      )
      .all() as { source_type: string; cnt: number }[];
    const scopeRows = db
      .prepare(
        `SELECT scope, COUNT(*) as cnt FROM knowledge_entries WHERE status != 'deleted' GROUP BY scope`
      )
      .all() as { scope: string; cnt: number }[];

    // Confidence histogram: 5 buckets (0-0.2, 0.2-0.4, 0.4-0.6, 0.6-0.8, 0.8-1.0)
    const confRows = db
      .prepare(
        `SELECT
          CASE
            WHEN confidence < 0.2 THEN '0.0-0.2'
            WHEN confidence < 0.4 THEN '0.2-0.4'
            WHEN confidence < 0.6 THEN '0.4-0.6'
            WHEN confidence < 0.8 THEN '0.6-0.8'
            ELSE '0.8-1.0'
          END as bucket,
          COUNT(*) as cnt
        FROM knowledge_entries
        WHERE status != 'deleted'
        GROUP BY bucket
        ORDER BY bucket`
      )
      .all() as { bucket: string; cnt: number }[];

    // --- Activity ---
    const recentCreated = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM knowledge_entries WHERE created_at > datetime('now', '-' || ? || ' days')`
        )
        .get(daysStr) as { cnt: number }
    ).cnt;
    const recentUpdated = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM knowledge_entries WHERE updated_at > datetime('now', '-' || ? || ' days')`
        )
        .get(daysStr) as { cnt: number }
    ).cnt;
    const recentUsed = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM knowledge_entries WHERE last_used_at > datetime('now', '-' || ? || ' days')`
        )
        .get(daysStr) as { cnt: number }
    ).cnt;
    const staleCount = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM knowledge_entries WHERE status = 'active' AND (last_used_at IS NULL OR last_used_at < datetime('now', '-30 days'))`
        )
        .get() as { cnt: number }
    ).cnt;

    const topEntries = db
      .prepare(
        `SELECT id, content, use_count, confidence FROM knowledge_entries WHERE status = 'active' ORDER BY use_count DESC LIMIT 10`
      )
      .all() as { id: string; content: string; use_count: number; confidence: number }[];

    // --- Lifecycle ---
    const avgConf = (
      db
        .prepare(`SELECT AVG(confidence) as avg FROM knowledge_entries WHERE status = 'active'`)
        .get() as { avg: number | null }
    ).avg;
    const contestedCount = (
      db
        .prepare(`SELECT COUNT(*) as cnt FROM knowledge_entries WHERE status = 'contested'`)
        .get() as { cnt: number }
    ).cnt;
    const autoExtractedCount = (
      db
        .prepare(`SELECT COUNT(*) as cnt FROM knowledge_entries WHERE tags LIKE '%auto-extracted%'`)
        .get() as { cnt: number }
    ).cnt;
    const manualCount = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM knowledge_entries WHERE source_type = 'session' AND tags NOT LIKE '%auto-extracted%'`
        )
        .get() as { cnt: number }
    ).cnt;

    // --- Hygiene ---
    const consolidationCount = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM knowledge_entries WHERE source_type = 'consolidation' AND status = 'active'`
        )
        .get() as { cnt: number }
    ).cnt;
    const mergesLast24h = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM knowledge_events WHERE event_type = 'auto_merge' AND created_at > datetime('now', '-1 day')`
        )
        .get() as { cnt: number }
    ).cnt;
    const conflictsLast24h = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM knowledge_events WHERE event_type = 'auto_conflict' AND created_at > datetime('now', '-1 day')`
        )
        .get() as { cnt: number }
    ).cnt;
    const normalizationsLast24h = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM knowledge_events WHERE event_type = 'normalization' AND created_at > datetime('now', '-1 day')`
        )
        .get() as { cnt: number }
    ).cnt;

    const toRecord = (rows: { cnt: number }[], key: string): Record<string, number> => {
      const result: Record<string, number> = {};
      for (const row of rows) {
        result[(row as Record<string, unknown>)[key] as string] = row.cnt;
      }
      return result;
    };

    return {
      inventory: {
        total: totalRow.cnt,
        byStatus: toRecord(statusRows, 'status'),
        byCategory: toRecord(categoryRows, 'category'),
        bySourceType: toRecord(sourceTypeRows, 'source_type'),
        byScope: toRecord(scopeRows, 'scope'),
        confidenceHistogram: toRecord(confRows, 'bucket'),
      },
      activity: {
        recentCreated,
        recentUpdated,
        recentUsed,
        staleCount,
        topEntries: topEntries.map((e) => ({
          id: e.id,
          content: e.content.slice(0, 120),
          useCount: e.use_count,
          confidence: e.confidence,
        })),
      },
      lifecycle: {
        avgConfidence: avgConf ?? 0,
        contestedCount,
        autoExtractedCount,
        manualCount,
      },
      hygiene: {
        consolidationCount,
        mergesLast24h,
        conflictsLast24h,
        normalizationsLast24h,
      },
    };
  },

  // ── Session Knowledge Refs ──────────────────────────────────────────
  addSessionRef: (
    sessionId: string,
    entryId: string,
    refType: string,
    clientMessageId?: string
  ): void => {
    db.prepare(
      `INSERT OR IGNORE INTO session_knowledge_refs (session_id, entry_id, ref_type, client_message_id)
       VALUES (?, ?, ?, ?)`
    ).run(sessionId, entryId, refType, clientMessageId ?? null);
  },

  getSessionRefs: (
    sessionId: string
  ): Array<{
    entryId: string;
    refType: string;
    createdAt: string;
    clientMessageId: string | null;
    clearedAt: string | null;
  }> => {
    return db
      .prepare(
        `SELECT entry_id as entryId, ref_type as refType, created_at as createdAt, client_message_id as clientMessageId, cleared_at as clearedAt
         FROM session_knowledge_refs
         WHERE session_id = ?
         ORDER BY created_at ASC`
      )
      .all(sessionId) as Array<{
      entryId: string;
      refType: string;
      createdAt: string;
      clientMessageId: string | null;
      clearedAt: string | null;
    }>;
  },

  /**
   * Get entry IDs of active (non-cleared) session refs.
   * Used for dedup: only active refs prevent re-injection.
   */
  getActiveSessionRefEntryIds: (sessionId: string): string[] => {
    const rows = db
      .prepare(
        `SELECT DISTINCT entry_id
         FROM session_knowledge_refs
         WHERE session_id = ? AND cleared_at IS NULL`
      )
      .all(sessionId) as Array<{ entry_id: string }>;
    return rows.map((r) => r.entry_id);
  },

  /**
   * Soft-clear ALL session refs created before a given timestamp, regardless of type.
   * Used after compaction: both injection and extraction refs are stale because
   * the entire pre-compact context is gone. Sets cleared_at instead of deleting
   * so that UI can still display historical injection indicators.
   */
  clearSessionRefsBefore: (sessionId: string, before: string): number => {
    return (
      db
        .prepare(
          `UPDATE session_knowledge_refs
         SET cleared_at = CURRENT_TIMESTAMP
         WHERE session_id = ? AND datetime(created_at) < datetime(?) AND cleared_at IS NULL`
        )
        .run(sessionId, before) as { changes: number }
    ).changes;
  },

  // ── Knowledge Feedback (append-only audit log) ─────────────────────
  insertFeedback: (entryId: string, sessionId: string, rating: string, refType: string): void => {
    db.prepare(
      `INSERT INTO knowledge_feedback (entry_id, session_id, rating, ref_type)
       VALUES (?, ?, ?, ?)`
    ).run(entryId, sessionId, rating, refType);
  },

  getFeedbacksByEntry: (
    entryId: string
  ): Array<{ sessionId: string; rating: string; refType: string; createdAt: string }> => {
    return db
      .prepare(
        `SELECT session_id as sessionId, rating, ref_type as refType, created_at as createdAt
         FROM knowledge_feedback WHERE entry_id = ? ORDER BY created_at DESC`
      )
      .all(entryId) as Array<{
      sessionId: string;
      rating: string;
      refType: string;
      createdAt: string;
    }>;
  },

  getFeedbacksForSession: (
    sessionId: string
  ): Array<{ entryId: string; rating: string; refType: string }> => {
    return db
      .prepare(
        `SELECT entry_id as entryId, rating, ref_type as refType
         FROM knowledge_feedback WHERE session_id = ?`
      )
      .all(sessionId) as Array<{ entryId: string; rating: string; refType: string }>;
  },

  // ── Knowledge Events (Observability) ────────────────────────────────

  recordEvent: (options: RecordEventOptions): void => {
    db.prepare(
      `INSERT INTO knowledge_events (
        event_type, session_id, project_path,
        keywords, fts_query, candidates_count, filtered_count,
        injected_count, injected_ids, dropped,
        entry_id, extraction_method, dedup_matched_id,
        rating_type, rating, feedback_source,
        config_key, old_value, new_value,
        metadata
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      options.eventType,
      options.sessionId ?? null,
      options.projectPath ?? null,
      options.keywords ? JSON.stringify(options.keywords) : null,
      options.ftsQuery ?? null,
      options.candidatesCount ?? null,
      options.filteredCount ?? null,
      options.injectedCount ?? null,
      options.injectedIds ? JSON.stringify(options.injectedIds) : null,
      null, // dropped — legacy column, no longer populated
      options.entryId ?? null,
      options.extractionMethod ?? null,
      options.dedupMatchedId ?? null,
      options.ratingType ?? null,
      options.rating ?? null,
      options.feedbackSource ?? null,
      null, // config_key — legacy column (calibration removed)
      null, // old_value — legacy column (calibration removed)
      null, // new_value — legacy column (calibration removed)
      options.metadata ? JSON.stringify(options.metadata) : null
    );
  },

  getRecentEvents: (
    eventTypes: KnowledgeEventType[],
    limit: number = 50
  ): Array<{ event_type: string; [key: string]: unknown }> => {
    const placeholders = eventTypes.map(() => '?').join(', ');
    return db
      .prepare(
        `SELECT * FROM knowledge_events
         WHERE event_type IN (${placeholders})
         ORDER BY created_at DESC LIMIT ?`
      )
      .all(...eventTypes, limit) as Array<{ event_type: string; [key: string]: unknown }>;
  },

  // ── Knowledge Config ────────────────────────────────────────────────

  getConfig: (
    key: string
  ): { value: number; minBound: number | null; maxBound: number | null } | null => {
    const row = db
      .prepare('SELECT value, min_bound, max_bound FROM knowledge_config WHERE key = ?')
      .get(key) as
      | { value: number; min_bound: number | null; max_bound: number | null }
      | undefined;
    if (!row) return null;
    return { value: row.value, minBound: row.min_bound, maxBound: row.max_bound };
  },

  setConfig: (key: string, value: number, updatedBy: 'auto' | 'human' = 'auto'): void => {
    db.prepare(
      `INSERT INTO knowledge_config (key, value, updated_by, updated_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(key) DO UPDATE SET value = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP`
    ).run(key, value, updatedBy, value, updatedBy);
  },

  deleteConfigKeys: (keys: string[]): void => {
    if (keys.length === 0) return;
    const placeholders = keys.map(() => '?').join(',');
    db.prepare(`DELETE FROM knowledge_config WHERE key IN (${placeholders})`).run(...keys);
  },

  getAllConfig: (): Array<{
    key: string;
    value: number;
    minBound: number | null;
    maxBound: number | null;
    updatedAt: string;
    updatedBy: string | null;
  }> => {
    return db
      .prepare(
        `SELECT key, value, min_bound as minBound, max_bound as maxBound,
                updated_at as updatedAt, updated_by as updatedBy
         FROM knowledge_config ORDER BY key`
      )
      .all() as Array<{
      key: string;
      value: number;
      minBound: number | null;
      maxBound: number | null;
      updatedAt: string;
      updatedBy: string | null;
    }>;
  },

  // ── Extended Feedback (with rating_type and source) ─────────────────

  insertFeedbackExtended: (
    entryId: string,
    sessionId: string,
    rating: string,
    refType: string,
    ratingType: 'relevance' | 'quality' = 'relevance',
    source: 'human' | 'agent' = 'human'
  ): void => {
    db.prepare(
      `INSERT INTO knowledge_feedback (entry_id, session_id, rating, ref_type, rating_type, source)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(entryId, sessionId, rating, refType, ratingType, source);
  },

  /**
   * Take a daily snapshot of key metrics for trend analysis.
   * Called by KnowledgeLifecycleService after successful cleanup.
   */
  takeMetricsSnapshot(): void {
    try {
      const today = new Date().toISOString().split('T')[0]; // 'YYYY-MM-DD'

      const metrics: Array<[string, number]> = [
        [
          'avg_confidence',
          (
            db
              .prepare(`SELECT AVG(confidence) as v FROM knowledge_entries WHERE status = 'active'`)
              .get() as { v: number | null }
          ).v ?? 0,
        ],
        [
          'active_count',
          (
            db
              .prepare(`SELECT COUNT(*) as v FROM knowledge_entries WHERE status = 'active'`)
              .get() as { v: number }
          ).v,
        ],
        [
          'deprecated_count',
          (
            db
              .prepare(`SELECT COUNT(*) as v FROM knowledge_entries WHERE status = 'deprecated'`)
              .get() as { v: number }
          ).v,
        ],
        [
          'stale_count',
          (
            db
              .prepare(
                `SELECT COUNT(*) as v FROM knowledge_entries WHERE status = 'active' AND (last_used_at IS NULL OR last_used_at < datetime('now', '-30 days'))`
              )
              .get() as { v: number }
          ).v,
        ],
        [
          'total_entries',
          (
            db
              .prepare(`SELECT COUNT(*) as v FROM knowledge_entries WHERE status != 'deleted'`)
              .get() as { v: number }
          ).v,
        ],
        // ── Hygiene metrics ──
        [
          'consolidation_count',
          (
            db
              .prepare(
                `SELECT COUNT(*) as v FROM knowledge_entries WHERE source_type = 'consolidation' AND status = 'active'`
              )
              .get() as { v: number }
          ).v,
        ],
        [
          'merge_count_24h',
          (
            db
              .prepare(
                `SELECT COUNT(*) as v FROM knowledge_events WHERE event_type = 'auto_merge' AND created_at > datetime('now', '-1 day')`
              )
              .get() as { v: number }
          ).v,
        ],
        [
          'conflict_count_24h',
          (
            db
              .prepare(
                `SELECT COUNT(*) as v FROM knowledge_events WHERE event_type = 'auto_conflict' AND created_at > datetime('now', '-1 day')`
              )
              .get() as { v: number }
          ).v,
        ],
      ];

      // Compute ratio metrics (require active_count as denominator)
      const activeCount = (
        db.prepare(`SELECT COUNT(*) as v FROM knowledge_entries WHERE status = 'active'`).get() as {
          v: number;
        }
      ).v;

      if (activeCount > 0) {
        const usedCount = (
          db
            .prepare(
              `SELECT COUNT(*) as v FROM knowledge_entries WHERE status = 'active' AND use_count > 0`
            )
            .get() as { v: number }
        ).v;
        metrics.push(['fts_hit_rate', usedCount / activeCount]);

        const unusedCount = (
          db
            .prepare(
              `SELECT COUNT(*) as v FROM knowledge_entries WHERE status = 'active' AND use_count = 0`
            )
            .get() as { v: number }
        ).v;
        metrics.push(['empty_rate', unusedCount / activeCount]);

        const withEvidenceCount = (
          db
            .prepare(
              `SELECT COUNT(*) as v FROM knowledge_entries WHERE status = 'active' AND evidence IS NOT NULL AND evidence != '[]' AND evidence != ''`
            )
            .get() as { v: number }
        ).v;
        metrics.push(['citation_rate', withEvidenceCount / activeCount]);
      } else {
        metrics.push(['fts_hit_rate', 0]);
        metrics.push(['empty_rate', 0]);
        metrics.push(['citation_rate', 0]);
      }

      const stmt = db.prepare(
        `INSERT OR IGNORE INTO knowledge_metrics_snapshots (snapshot_date, metric_key, value) VALUES (?, ?, ?)`
      );

      const transaction = db.transaction((rows: Array<[string, number]>) => {
        for (const [key, value] of rows) {
          stmt.run(today, key, value);
        }
      });

      transaction(metrics);
      log.debug('Metrics snapshot taken', { today, metricCount: metrics.length });
    } catch (err) {
      log.error('Failed to take metrics snapshot', { err });
    }
  },

  /**
   * Get metrics history for trend charts.
   * Returns dates array and series Record<metric_key, values[]> aligned by date index.
   */
  getMetricsHistory(days: number = 30): {
    dates: string[];
    series: Record<string, (number | null)[]>;
  } {
    log.debug('Fetching metrics history', { days });
    const rows = db
      .prepare(
        `
      SELECT snapshot_date, metric_key, value
      FROM knowledge_metrics_snapshots
      WHERE snapshot_date >= date('now', '-' || CAST(? AS TEXT) || ' days')
      ORDER BY snapshot_date ASC, metric_key ASC
    `
      )
      .all(days) as Array<{ snapshot_date: string; metric_key: string; value: number }>;

    const dateSet = new Set<string>();
    const series: Record<string, Array<{ date: string; value: number }>> = {};

    for (const row of rows) {
      dateSet.add(row.snapshot_date);
      if (!series[row.metric_key]) {
        series[row.metric_key] = [];
      }
      series[row.metric_key].push({ date: row.snapshot_date, value: row.value });
    }

    // Fill missing dates with null/last-known for each metric
    const dates = Array.from(dateSet).sort();
    const result: Record<string, (number | null)[]> = {};

    for (const [key, data] of Object.entries(series)) {
      const dateToValue = new Map(data.map((d) => [d.date, d.value]));
      result[key] = dates.map((d) => dateToValue.get(d) ?? null);
    }

    return { dates, series: result };
  },
};

// ============================================================================
// Extraction Progress (Archaeology Agent)
// ============================================================================

export const extractionProgressDb = {
  /**
   * Get or create extraction progress for a session.
   */
  getProgress(sessionId: string): ExtractionProgress | null {
    return (
      (db.prepare('SELECT * FROM extraction_progress WHERE session_id = ?').get(sessionId) as
        | ExtractionProgress
        | undefined) ?? null
    );
  },

  /**
   * List sessions with unprocessed messages.
   * Returns sessions where total_messages > processed_up_to.
   */
  getPendingSessions(projectName: string, limit: number = 20): ExtractionProgress[] {
    return db
      .prepare(
        `SELECT * FROM extraction_progress
         WHERE project_name = ? AND processed_up_to < total_messages
         ORDER BY last_processed_at ASC
         LIMIT ?`
      )
      .all(projectName, limit) as ExtractionProgress[];
  },

  /**
   * Upsert extraction progress for a session.
   */
  upsertProgress(
    sessionId: string,
    projectName: string,
    processedUpTo: number,
    totalMessages: number,
    extractedCount: number,
    skippedCount: number
  ): void {
    db.prepare(
      `INSERT INTO extraction_progress
         (session_id, project_name, processed_up_to, total_messages,
          last_processed_at, extracted_count, skipped_count)
       VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET
         processed_up_to = excluded.processed_up_to,
         total_messages = excluded.total_messages,
         last_processed_at = CURRENT_TIMESTAMP,
         extracted_count = extraction_progress.extracted_count + excluded.extracted_count,
         skipped_count = extraction_progress.skipped_count + excluded.skipped_count`
    ).run(sessionId, projectName, processedUpTo, totalMessages, extractedCount, skippedCount);
  },

  /**
   * Register a session for archaeology tracking (called when session data is discovered).
   * Only inserts if no row exists yet.
   */
  registerSession(sessionId: string, projectName: string, totalMessages: number): void {
    db.prepare(
      `INSERT OR IGNORE INTO extraction_progress
         (session_id, project_name, processed_up_to, total_messages, extracted_count, skipped_count)
       VALUES (?, ?, 0, ?, 0, 0)`
    ).run(sessionId, projectName, totalMessages);
  },

  /**
   * Update total_messages for a session (when session grows).
   */
  updateTotalMessages(sessionId: string, totalMessages: number): void {
    db.prepare('UPDATE extraction_progress SET total_messages = ? WHERE session_id = ?').run(
      totalMessages,
      sessionId
    );
  },
};

export { knowledgeDb };

// ============================================================================
// Session Links
// ============================================================================

export const sessionLinksDb = {
  /**
   * Insert a session link. INSERT OR IGNORE to avoid duplicates.
   */
  insertLink(sourceSessionId: string, targetSessionId: string, linkType: string): void {
    const id = randomUUID();
    db.prepare(
      `INSERT OR IGNORE INTO session_links (id, source_session_id, target_session_id, link_type)
       VALUES (?, ?, ?, ?)`
    ).run(id, sourceSessionId, targetSessionId, linkType);
  },

  /**
   * Get all source session IDs linked to a given target session.
   * Used by knowledge injection to expand scopes.
   */
  getLinkedSourceSessions(targetSessionId: string): string[] {
    const rows = db
      .prepare(
        `SELECT DISTINCT source_session_id
         FROM session_links
         WHERE target_session_id = ?`
      )
      .all(targetSessionId) as Array<{ source_session_id: string }>;
    return rows.map((r) => r.source_session_id);
  },

  /**
   * Delete all links where a session is either source or target.
   * Called on session deletion.
   */
  deleteSessionLinks(sessionId: string): number {
    return (
      db
        .prepare(`DELETE FROM session_links WHERE source_session_id = ? OR target_session_id = ?`)
        .run(sessionId, sessionId) as { changes: number }
    ).changes;
  },

  /**
   * Get all session links for a given session (both directions merged).
   * JOINs app_sessions to include linked session summary.
   */
  getSessionLinks(sessionId: string): Array<{
    linkedSessionId: string;
    linkType: string;
    direction: 'outgoing' | 'incoming';
    createdAt: string;
    summary: string | null;
  }> {
    const rows = db
      .prepare(
        `SELECT
           sl.target_session_id AS linked_session_id,
           sl.link_type,
           'outgoing' AS direction,
           sl.created_at,
           a.summary
         FROM session_links sl
         LEFT JOIN app_sessions a ON a.app_session_id = sl.target_session_id
         WHERE sl.source_session_id = ?
         UNION ALL
         SELECT
           sl.source_session_id AS linked_session_id,
           sl.link_type,
           'incoming' AS direction,
           sl.created_at,
           a.summary
         FROM session_links sl
         LEFT JOIN app_sessions a ON a.app_session_id = sl.source_session_id
         WHERE sl.target_session_id = ?`
      )
      .all(sessionId, sessionId) as Array<{
      linked_session_id: string;
      link_type: string;
      direction: 'outgoing' | 'incoming';
      created_at: string;
      summary: string | null;
    }>;

    // Deduplicate bidirectional links: same linkedSessionId appears as both outgoing and incoming.
    // Keep whichever row came first; merge means the user sees one row per linked session.
    const seen = new Map<
      string,
      {
        linkedSessionId: string;
        linkType: string;
        direction: 'outgoing' | 'incoming';
        createdAt: string;
        summary: string | null;
      }
    >();
    for (const r of rows) {
      if (!seen.has(r.linked_session_id)) {
        seen.set(r.linked_session_id, {
          linkedSessionId: r.linked_session_id,
          linkType: r.link_type,
          direction: r.direction,
          createdAt: r.created_at,
          summary: r.summary,
        });
      }
    }
    return [...seen.values()];
  },

  /**
   * Delete the bidirectional link between two sessions.
   * Returns the number of rows deleted.
   */
  deleteLinkBetween(sessionId1: string, sessionId2: string): number {
    return (
      db
        .prepare(
          `DELETE FROM session_links
           WHERE (source_session_id = ? AND target_session_id = ?)
              OR (source_session_id = ? AND target_session_id = ?)`
        )
        .run(sessionId1, sessionId2, sessionId2, sessionId1) as { changes: number }
    ).changes;
  },

  /**
   * Get link counts for multiple session IDs.
   * Returns a Map of sessionId -> distinct linked session count.
   */
  getLinkCounts(sessionIds: string[]): Map<string, number> {
    if (sessionIds.length === 0) return new Map();
    const result = new Map<string, number>();
    const countStmt = db.prepare(
      `SELECT COUNT(*) as cnt FROM (
         SELECT DISTINCT target_session_id AS linked FROM session_links WHERE source_session_id = ?
         UNION
         SELECT DISTINCT source_session_id AS linked FROM session_links WHERE target_session_id = ?
       )`
    );
    for (const sid of sessionIds) {
      const row = countStmt.get(sid, sid) as { cnt: number };
      if (row.cnt > 0) {
        result.set(sid, row.cnt);
      }
    }
    return result;
  },
};

// Export the type of knowledgeDb for use in other modules
// Note: We define this explicitly because the object is too large for TypeScript to infer correctly
export interface KnowledgeDb {
  create: (
    content: string,
    category: KnowledgeCategory,
    options?: CreateKnowledgeOptions
  ) => KnowledgeEntry;
  getById: (id: string) => KnowledgeEntry | null;
  update: (id: string, updates: UpdateKnowledgeOptions) => KnowledgeEntry;
  delete: (id: string) => void;
  query: (options: QueryKnowledgeOptions) => KnowledgeEntry[];
  list: (options: ListKnowledgeOptions) => { entries: KnowledgeEntry[]; totalCount: number };
  setConfig: (key: string, value: number, updatedBy: 'auto' | 'human') => void;
  deleteConfigKeys: (keys: string[]) => void;
  getConfig: (
    key: string
  ) => { value: number; minBound: number | null; maxBound: number | null } | null;
  takeMetricsSnapshot: () => void;
  getMetricsHistory: (days?: number) => {
    dates: string[];
    series: Record<string, (number | null)[]>;
  };
  appendSupersedes: (winnerId: string, loserId: string) => void;
  getActiveNonSeedEntries: () => Array<{
    id: string;
    content: string;
    scope: string;
    category: string;
    confidence: number;
  }>;
}
