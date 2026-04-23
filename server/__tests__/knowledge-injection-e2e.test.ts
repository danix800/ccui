/**
 * E2E Tests: Knowledge Injection — S-03 and S-09
 *
 * Calls buildKnowledgeBlock() directly with an in-memory SQLite database to verify:
 *  - Layer A: FTS keyword matching routes relevant entries to taskContext
 *  - Layer C: Behavior hints appear in formatted output
 *
 * Test scenarios:
 *  S-03: Session 启动知识注入 (Claude provider) — FTS + Layer C 验证
 *  S-09: FTS 注入 vs 列表注入对比 (Layer A)
 *
 * Scoping strategy for S-09:
 *   Auth entries are placed in 'global' scope and cache entries in 'project:test-project' scope.
 *   This guarantees both topics appear in list-mode output because:
 *   - The global scope query (limit 5) always returns global auth entries separately.
 *   - The project scope query returns project cache entries (limit 10).
 *   - After dedup, both sets are included.
 *   Without this split, the project scope list query (ORDER BY updated_at DESC LIMIT 10)
 *   could fill up with only cache entries when all entries have the same timestamp
 *   (a common occurrence in fast unit tests with second-precision CURRENT_TIMESTAMP).
 */

import path from 'path';
import { fileURLToPath } from 'url';

import { jest, beforeAll, beforeEach, describe, test, expect } from '@jest/globals';
import Database from 'better-sqlite3';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ============================================================================
// In-memory test database (same schema as knowledge.test.ts)
// ============================================================================

const KNOWLEDGE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS knowledge_entries (
    id            TEXT PRIMARY KEY,
    content       TEXT NOT NULL,
    title         TEXT DEFAULT '',
    scope         TEXT NOT NULL DEFAULT 'global',
    project_id    TEXT,
    branch        TEXT,
    category      TEXT NOT NULL,
    tags          TEXT,
    confidence    REAL DEFAULT 0.7,
    source_type   TEXT NOT NULL DEFAULT 'session',
    source_id     TEXT,
    source_tool   TEXT,
    evidence      TEXT,
    created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_used_at  DATETIME,
    use_count     INTEGER DEFAULT 0,
    supersedes    TEXT,
    status        TEXT DEFAULT 'active',
    injection_count  INTEGER DEFAULT 0,
    drop_count       INTEGER DEFAULT 0,
    last_injected_at DATETIME,
    feedback_positive INTEGER DEFAULT 0,
    feedback_negative INTEGER DEFAULT 0
  );

  CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(
    title,
    content,
    tags,
    category,
    content='knowledge_entries',
    content_rowid='rowid'
  );

  CREATE TRIGGER IF NOT EXISTS knowledge_ai AFTER INSERT ON knowledge_entries BEGIN
    INSERT INTO knowledge_fts(rowid, title, content, tags, category)
    VALUES (new.rowid, new.title, new.content, new.tags, new.category);
  END;

  CREATE TRIGGER IF NOT EXISTS knowledge_ad AFTER DELETE ON knowledge_entries BEGIN
    INSERT INTO knowledge_fts(knowledge_fts, rowid, title, content, tags, category)
    VALUES('delete', old.rowid, old.title, old.content, old.tags, old.category);
  END;

  CREATE TRIGGER IF NOT EXISTS knowledge_au AFTER UPDATE ON knowledge_entries BEGIN
    INSERT INTO knowledge_fts(knowledge_fts, rowid, title, content, tags, category)
    VALUES('delete', old.rowid, old.title, old.content, old.tags, old.category);
    INSERT INTO knowledge_fts(rowid, title, content, tags, category)
    VALUES (new.rowid, new.title, new.content, new.tags, new.category);
  END;

  CREATE TABLE IF NOT EXISTS knowledge_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    session_id TEXT,
    project_path TEXT,
    keywords TEXT,
    fts_query TEXT,
    candidates_count INTEGER,
    filtered_count INTEGER,
    injected_count INTEGER,
    injected_ids TEXT,
    dropped TEXT,
    entry_id TEXT,
    extraction_method TEXT,
    dedup_matched_id TEXT,
    rating_type TEXT,
    rating TEXT,
    feedback_source TEXT,
    config_key TEXT,
    old_value REAL,
    new_value REAL,
    metadata TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_ke_type ON knowledge_events(event_type);
  CREATE INDEX IF NOT EXISTS idx_ke_created ON knowledge_events(created_at);

  CREATE TABLE IF NOT EXISTS session_knowledge_refs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    entry_id TEXT NOT NULL,
    ref_type TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    cleared_at DATETIME,
    client_message_id TEXT,
    UNIQUE(session_id, entry_id, ref_type)
  );
  CREATE INDEX IF NOT EXISTS idx_skr_session ON session_knowledge_refs(session_id);
  CREATE INDEX IF NOT EXISTS idx_skr_entry ON session_knowledge_refs(entry_id);
  CREATE INDEX IF NOT EXISTS idx_skr_entry_active ON session_knowledge_refs(entry_id) WHERE cleared_at IS NULL;
`;

const testDb = new Database(':memory:');
testDb.exec(KNOWLEDGE_SCHEMA);

// ============================================================================
// Module mocks (must be declared before any dynamic imports)
// ============================================================================

jest.unstable_mockModule('@server/database/connection', () => ({
  db: testDb,
  getFtsTokenizer: jest.fn(() => 'trigram'),
  isJiebaAvailable: jest.fn(() => false),
  tokenizeWithJieba: jest.fn(() => null),
  initializeDatabase: jest.fn(),
  runMigrations: jest.fn(),
}));

const mockLog = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: () => mockLog,
}));

// resolveProjectId returns 'test-project', so buildKnowledgeBlock queries
// scopes: ['global', 'project:test-project']
jest.unstable_mockModule('@server/utils/project-identity', () => ({
  resolveProjectId: jest.fn(() => 'test-project'),
  getCurrentBranch: jest.fn(() => null),
}));

// ============================================================================
// Dynamic imports (after mocks)
// ============================================================================

let kDb: any; // knowledgeDb — for seeding test entries
let buildBlock: any; // buildKnowledgeBlock — the function under test

beforeAll(async () => {
  kDb = (await import('@server/database/knowledge')).knowledgeDb;
  buildBlock = (await import('@server/utils/knowledge-injection')).buildKnowledgeBlock;
});

// Clear all entries before each test
beforeEach(() => {
  testDb.exec('DELETE FROM session_knowledge_refs');
  testDb.exec('DELETE FROM knowledge_events');
  testDb.exec('DELETE FROM knowledge_entries');
  jest.clearAllMocks();
});

// ============================================================================
// Constants
// ============================================================================

/** Project scope that matches the mocked resolveProjectId('test-project') */
const PROJECT_SCOPE = 'project:test-project';

/** projectPath argument — actual value doesn't matter, resolveProjectId is mocked */
const PROJECT_PATH = '/tmp/test-project';

// ============================================================================
// S-03 Seed helpers (all entries in PROJECT_SCOPE)
// ============================================================================

/**
 * Seed N entries about WebSocket reconnect heartbeat.
 * Each entry has a unique WS_ENTRY_N marker.
 */
function seedWebSocketEntries(count: number = 3): any[] {
  const entries = [];
  for (let i = 0; i < count; i++) {
    entries.push(
      kDb.create(
        `WebSocket reconnect heartbeat WS_ENTRY_${i + 1}: handle heartbeat timeout and reconnect backoff logic`,
        'pattern',
        { scope: PROJECT_SCOPE, confidence: 0.8 }
      )
    );
  }
  return entries;
}

/**
 * Seed N entries about database migration schema.
 * Each entry has a unique DB_ENTRY_N marker.
 */
function seedDatabaseEntries(count: number = 3): any[] {
  const entries = [];
  for (let i = 0; i < count; i++) {
    entries.push(
      kDb.create(
        `database migration schema DB_ENTRY_${i + 1}: run migration with schema version rollback procedure`,
        'pattern',
        { scope: PROJECT_SCOPE, confidence: 0.8 }
      )
    );
  }
  return entries;
}

/**
 * Seed N entries about unrelated topics (no websocket/database keywords).
 * Each entry has a unique UNRELATED_ENTRY_N marker.
 */
function seedUnrelatedEntries(count: number = 4): any[] {
  const topics = [
    'CSS grid layout UNRELATED_ENTRY_1: responsive breakpoints flexbox alignment',
    'PDF generation UNRELATED_ENTRY_2: report printing margins page layout rendering',
    'SMTP configuration UNRELATED_ENTRY_3: email relay server TLS encryption port',
    'DNS propagation UNRELATED_ENTRY_4: nameserver resolver lookup records',
  ];
  const entries = [];
  for (let i = 0; i < count; i++) {
    entries.push(
      kDb.create(topics[i % topics.length], 'pattern', {
        scope: PROJECT_SCOPE,
        confidence: 0.8,
      })
    );
  }
  return entries;
}

// ============================================================================
// S-09 Seed helpers (auth in 'global', cache in PROJECT_SCOPE)
//
// Using separate scopes ensures both topics appear in list mode:
// - global scope query (limit 5) → 5 auth entries
// - project scope query (limit 10) → 10 cache entries
// - After dedup: both topics present
//
// In FTS mode with JWT context:
// - global scope FTS → finds auth entries (contain JWT/token/refresh/rotation)
// - project scope FTS → finds auth entries from global (propagated by scope OR logic)
// - Cache entries (caching Redis TTL) don't match JWT keywords → 0 cache in FTS results
// ============================================================================

/**
 * Seed 10 authentication JWT token entries in GLOBAL scope with OLD timestamps.
 * Each entry has a unique AUTH_ENTRY_N marker.
 *
 * Auth entries use 'global' scope AND older updated_at (1 minute ago). This
 * combination ensures list-mode output includes both topics:
 *
 * - Global scope query (limit 5): returns global auth entries (the only global entries).
 * - Project scope query (limit 10, ORDER BY updated_at DESC): returns the 10 most-recent
 *   entries from (project:test-project OR global). Cache entries (inserted after auth,
 *   newer updated_at) fill the limit, excluding the older auth entries.
 * - After dedup: 5 global auth + 10 project cache → both topics present.
 *
 * Without the timestamp update, all entries have the same CURRENT_TIMESTAMP (second
 * precision), making the project scope list order non-deterministic — auth entries
 * (inserted first, lower rowid) often fill the limit and exclude cache entries.
 */
function seedAuthEntries(): any[] {
  const entries = [];
  for (let i = 0; i < 10; i++) {
    entries.push(
      kDb.create(
        `authentication JWT token AUTH_ENTRY_${i + 1}: validate token refresh rotation expiry bearer`,
        'pattern',
        { scope: 'global', confidence: 0.8 }
      )
    );
  }
  // Give auth entries an older timestamp so cache entries (newer) rank first
  // in the project scope list query (ORDER BY updated_at DESC LIMIT 10).
  // This guarantees cache entries appear within the limit.
  const placeholders = entries.map(() => '?').join(', ');
  testDb
    .prepare(
      `UPDATE knowledge_entries SET updated_at = datetime('now', '-1 minute') WHERE id IN (${placeholders})`
    )
    .run(...entries.map((e: any) => e.id));
  return entries;
}

/**
 * Seed 10 caching Redis TTL entries in PROJECT_SCOPE.
 * Each entry has a unique CACHE_ENTRY_N marker.
 */
function seedCachingEntries(): any[] {
  const entries = [];
  for (let i = 0; i < 10; i++) {
    entries.push(
      kDb.create(
        `caching Redis TTL CACHE_ENTRY_${i + 1}: Redis cache invalidation eviction policy memory store`,
        'pattern',
        { scope: PROJECT_SCOPE, confidence: 0.8 }
      )
    );
  }
  return entries;
}

/** Count how many AUTH_ENTRY_ markers appear in the output string */
function countAuthMarkers(output: string): number {
  return (output.match(/AUTH_ENTRY_/g) ?? []).length;
}

/** Count how many CACHE_ENTRY_ markers appear in the output string */
function countCacheMarkers(output: string): number {
  return (output.match(/CACHE_ENTRY_/g) ?? []).length;
}

// ============================================================================
// S-03: Session 启动知识注入 (Claude provider) — FTS + Layer C 验证
// ============================================================================

describe('S-03: Knowledge Injection on Session Start (FTS + Layer C)', () => {
  /**
   * S-03a: WebSocket taskContext → FTS routes WebSocket entries, NOT database entries.
   * Verifies Layer A: keyword extraction + FTS selects topic-relevant entries.
   */
  test('S-03a: WebSocket taskContext injects WebSocket entries, excludes database entries', async () => {
    // Seed 10 entries across 3 topics
    seedWebSocketEntries(3);
    seedDatabaseEntries(3);
    seedUnrelatedEntries(4);

    const result = await buildBlock(
      PROJECT_PATH,
      'claude',
      'fix the WebSocket reconnect logic bug'
    );
    const output = result.block;

    expect(output).not.toBe('');
    // WebSocket entries must be injected (FTS matched websocket/reconnect keywords)
    expect(output).toContain('WS_ENTRY');
    // Database entries must NOT appear (FTS query for WS keywords doesn't match DB content)
    expect(output).not.toContain('DB_ENTRY');
  });

  /**
   * S-03b: Layer C — output contains `<knowledge matched=` header.
   */
  test('S-03b: output contains knowledge XML tag header (Layer C)', async () => {
    seedWebSocketEntries(3);
    seedDatabaseEntries(3);
    seedUnrelatedEntries(4);

    const result = await buildBlock(
      PROJECT_PATH,
      'claude',
      'fix the WebSocket reconnect logic bug'
    );

    expect(result.block).toMatch(/<knowledge matched="/);
  });

  /**
   * S-03c: Layer C — "matched N/M" hint when injected < total.
   * With 3 WS entries injected out of 10 total active entries, the hint must appear.
   */
  test('S-03c: output contains "matched N/M" hint when total > injected', async () => {
    seedWebSocketEntries(3);
    seedDatabaseEntries(3);
    seedUnrelatedEntries(4);

    const result = await buildBlock(
      PROJECT_PATH,
      'claude',
      'fix the WebSocket reconnect logic bug'
    );

    // Pattern: matched="3/10"
    expect(result.block).toMatch(/matched="\d+\/\d+"/);
  });

  /**
   * S-03d: Switching to database taskContext → database entries injected, WebSocket excluded.
   * Verifies Layer A responds to different task contexts correctly.
   */
  test('S-03d: database taskContext injects database entries, excludes WebSocket entries', async () => {
    seedWebSocketEntries(3);
    seedDatabaseEntries(3);
    seedUnrelatedEntries(4);

    const result = await buildBlock(PROJECT_PATH, 'claude', 'run database migration');
    const output = result.block;

    expect(output).not.toBe('');
    // Database entries must be injected
    expect(output).toContain('DB_ENTRY');
    // WebSocket entries must NOT appear
    expect(output).not.toContain('WS_ENTRY');
  });

  /**
   * S-03e: Empty taskContext → extractKeywords returns [] → falls back to list mode.
   * The list mode returns any available entries (mixed topics).
   */
  test('S-03e: empty taskContext falls back to list mode (mixed topics)', async () => {
    seedWebSocketEntries(3);
    seedDatabaseEntries(3);
    seedUnrelatedEntries(4);

    const result = await buildBlock(PROJECT_PATH, 'claude', '');
    const output = result.block;

    expect(output).not.toBe('');
    // In list mode entries from at least one topic must appear
    const hasWS = output.includes('WS_ENTRY');
    const hasDB = output.includes('DB_ENTRY');
    const hasUnrelated = output.includes('UNRELATED_ENTRY');
    expect(hasWS || hasDB || hasUnrelated).toBe(true);
  });
});

// ============================================================================
// S-09: FTS 注入 vs 列表注入对比 (Layer A)
// ============================================================================

describe('S-09: FTS injection vs list injection comparison (Layer A)', () => {
  /**
   * S-09a: With JWT taskContext → FTS selects authentication entries.
   *
   * Auth entries (global scope) contain JWT/token/refresh/rotation keywords.
   * Cache entries (project scope) contain Redis/TTL/cache keywords — no JWT match.
   *
   * FTS query keywords from "implement JWT refresh token rotation":
   *   extractKeywords → ["jwt", "refresh", "token", "rotation"] (or similar)
   *   FTS: "jwt OR refresh OR token OR rotation"
   *
   * Expected: authCount ≥ 6, cacheCount ≤ 2
   */
  test('S-09a: JWT taskContext → majority auth entries (≥6), few caching (≤2)', async () => {
    seedAuthEntries(); // 10 auth in global scope
    seedCachingEntries(); // 10 cache in project scope

    const result = await buildBlock(PROJECT_PATH, 'claude', 'implement JWT refresh token rotation');
    const output = result.block;

    expect(output).not.toBe('');

    const authCount = countAuthMarkers(output);
    const cacheCount = countCacheMarkers(output);

    expect(authCount).toBeGreaterThanOrEqual(6);
    expect(cacheCount).toBeLessThanOrEqual(2);
  });

  /**
   * S-09b: No taskContext (undefined) → fallback path returns recent entries.
   *
   * When taskContext is undefined, the FTS path is skipped. The fallback calls
   * knowledgeRepo.query with categories filter, but the non-FTS list path returns
   * recent entries (up to limit). Verify that the injection produces non-empty output.
   */
  test('S-09b: undefined taskContext → fallback mode, recent entries injected', async () => {
    seedAuthEntries(); // 10 auth (pattern) in global scope
    seedCachingEntries(); // 10 cache (pattern) in project scope

    const result = await buildBlock(PROJECT_PATH, 'claude', undefined);
    const output = result.block;

    // Fallback should produce non-empty output from available entries
    expect(output).not.toBe('');
    // At least some entries should be injected
    const authCount = countAuthMarkers(output);
    const cacheCount = countCacheMarkers(output);
    expect(authCount + cacheCount).toBeGreaterThan(0);
  });

  /**
   * S-09c: Unrelated taskContext → FTS finds no hits → fallback gets entries →
   * keyword hit filter removes all (entries don't match unrelated keywords) → empty.
   *
   * This verifies the multi-keyword hit count filter: even when the fallback
   * returns entries, they are dropped because they don't contain any of the
   * FTS keywords extracted from the unrelated task context.
   */
  test('S-09c: unrelated taskContext with no FTS hits → keyword filter drops all → empty block', async () => {
    seedAuthEntries(); // 10 auth (pattern) in global scope
    seedCachingEntries(); // 10 cache (pattern) in project scope

    const result = await buildBlock(
      PROJECT_PATH,
      'claude',
      // Clearly unrelated keywords not present in any entry content
      'saxophone jazz performance notes scales'
    );
    const output = result.block;

    // Fallback entries are filtered out by keyword hit count filter
    // because none match "saxophone", "jazz", etc.
    expect(output).toBe('');
  });
});
