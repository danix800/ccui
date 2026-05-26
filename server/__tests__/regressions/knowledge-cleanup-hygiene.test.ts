/**
 * Regression tests for Phase 1 knowledge hygiene features:
 * - mergeDuplicateEntries (auto-merge at Jaccard >= 0.6)
 * - scanForConflicts (conflict detection at Jaccard [0.3, 0.6))
 * - normalizeContent (relative date → absolute date)
 * - Seed protection (seed entries are never merged or flagged)
 * - Idempotency (second cleanup run produces 0 changes)
 */

import { db } from '@server/database/connection';
import {
  runKnowledgeCleanup,
  mergeDuplicateEntries,
  scanForConflicts,
  normalizeContent,
} from '@server/jobs/knowledge-cleanup';

// ── Ensure required columns exist in test DB ─────────────────────────────
// The base knowledge_entries table is created by connection.ts or earlier tests.
// Some tests create a simplified schema lacking newer columns. We add them here
// to avoid "no column named X" errors regardless of test ordering.

function ensureSchema(): void {
  const cols = db
    .prepare("PRAGMA table_info('knowledge_entries')")
    .all()
    .map((r: any) => r.name as string);

  const migrations: Array<[string, string]> = [
    ['status', "ALTER TABLE knowledge_entries ADD COLUMN status TEXT DEFAULT 'active'"],
    ['supersedes', "ALTER TABLE knowledge_entries ADD COLUMN supersedes TEXT DEFAULT '[]'"],
    ['use_count', 'ALTER TABLE knowledge_entries ADD COLUMN use_count INTEGER DEFAULT 0'],
    ['last_used_at', 'ALTER TABLE knowledge_entries ADD COLUMN last_used_at DATETIME'],
    [
      'injection_count',
      'ALTER TABLE knowledge_entries ADD COLUMN injection_count INTEGER DEFAULT 0',
    ],
    ['drop_count', 'ALTER TABLE knowledge_entries ADD COLUMN drop_count INTEGER DEFAULT 0'],
    ['last_injected_at', 'ALTER TABLE knowledge_entries ADD COLUMN last_injected_at DATETIME'],
    [
      'feedback_positive',
      'ALTER TABLE knowledge_entries ADD COLUMN feedback_positive INTEGER DEFAULT 0',
    ],
    [
      'feedback_negative',
      'ALTER TABLE knowledge_entries ADD COLUMN feedback_negative INTEGER DEFAULT 0',
    ],
  ];

  for (const [col, ddl] of migrations) {
    if (!cols.includes(col)) {
      db.exec(ddl);
    }
  }

  // Ensure knowledge_events table exists with all required columns
  db.exec(`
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
  `);

  // Also ensure knowledge_events has newer columns if table existed from older test
  const eventCols = db
    .prepare("PRAGMA table_info('knowledge_events')")
    .all()
    .map((r: any) => r.name as string);

  const eventMigrations: Array<[string, string]> = [
    ['config_key', 'ALTER TABLE knowledge_events ADD COLUMN config_key TEXT'],
    ['old_value', 'ALTER TABLE knowledge_events ADD COLUMN old_value REAL'],
    ['new_value', 'ALTER TABLE knowledge_events ADD COLUMN new_value REAL'],
  ];

  for (const [col, ddl] of eventMigrations) {
    if (!eventCols.includes(col)) {
      db.exec(ddl);
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS knowledge_config (
      key TEXT PRIMARY KEY,
      value REAL NOT NULL,
      min_bound REAL,
      max_bound REAL,
      updated_by TEXT DEFAULT 'auto',
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS knowledge_metrics_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      snapshot_date TEXT NOT NULL,
      metric_key TEXT NOT NULL,
      metric_value REAL NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(snapshot_date, metric_key)
    );
  `);
}

// Unique prefix for test entries to avoid collision with other tests
const PREFIX = 'hygiene-test-';
let nextId = 0;
function testId(): string {
  return `${PREFIX}${++nextId}`;
}

function insertEntry(overrides: {
  id?: string;
  content: string;
  scope?: string;
  category?: string;
  confidence?: number;
  sourceType?: string;
  updatedAt?: string;
  tags?: string[];
}): string {
  const id = overrides.id ?? testId();
  const sql = [
    'INSERT INTO knowledge_entries',
    '  (id, content, title, scope, category, confidence, source_type, updated_at, tags, status)',
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ].join(' ');
  db.prepare(sql).run(
    id,
    overrides.content,
    '',
    overrides.scope ?? 'global',
    overrides.category ?? 'fact',
    overrides.confidence ?? 0.7,
    overrides.sourceType ?? 'session',
    overrides.updatedAt ?? new Date().toISOString(),
    JSON.stringify(overrides.tags ?? []),
    'active'
  );
  return id;
}

function getEntry(id: string) {
  return db.prepare('SELECT * FROM knowledge_entries WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
}

function cleanup(): void {
  db.prepare('DELETE FROM knowledge_entries WHERE id LIKE ?').run(PREFIX + '%');
  db.prepare('DELETE FROM knowledge_events WHERE metadata LIKE ?').run('%' + PREFIX + '%');
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('Knowledge cleanup hygiene (Phase 1)', () => {
  beforeAll(() => {
    ensureSchema();
  });

  afterEach(() => {
    cleanup();
  });

  afterAll(() => {
    cleanup();
  });

  // ── 1. Merge duplicates ──────────────────────────────────────────────

  describe('mergeDuplicateEntries', () => {
    it('merges entries with Jaccard >= 0.6, deprecating lower confidence', () => {
      // Two near-identical entries with different confidence
      const highId = insertEntry({
        content: 'use Redis for caching session tokens and user preferences',
        confidence: 0.9,
      });
      const lowId = insertEntry({
        content: 'use Redis for caching session tokens and user preferences data',
        confidence: 0.5,
      });

      const merged = mergeDuplicateEntries();
      expect(merged).toBe(1);

      const winner = getEntry(highId);
      const loser = getEntry(lowId);
      expect(winner?.status).toBe('active');
      expect(loser?.status).toBe('deprecated');

      // Winner's supersedes should contain the loser ID
      const supersedes = JSON.parse((winner?.supersedes as string) ?? '[]') as string[];
      expect(supersedes).toContain(lowId);
    });

    it('does not merge entries with Jaccard < 0.6', () => {
      const id1 = insertEntry({
        content: 'Redis is used for caching',
      });
      const id2 = insertEntry({
        content: 'PostgreSQL is used for persistent storage of user data',
      });

      const merged = mergeDuplicateEntries();
      expect(merged).toBe(0);
      expect(getEntry(id1)?.status).toBe('active');
      expect(getEntry(id2)?.status).toBe('active');
    });
  });

  // ── 2. Conflict scanning ─────────────────────────────────────────────

  describe('scanForConflicts', () => {
    it('marks entries with similarity in [0.3, 0.6) as contested', () => {
      // Two entries that are similar but not identical (Jaccard ~0.3-0.5)
      const id1 = insertEntry({
        content: 'deploy using Docker containers with automated CI pipeline on staging',
      });
      const id2 = insertEntry({
        content: 'deploy using Kubernetes pods with automated CI pipeline on production',
      });

      const detected = scanForConflicts();
      expect(detected).toBeGreaterThanOrEqual(1);

      const e1 = getEntry(id1);
      const e2 = getEntry(id2);
      expect(e1?.status).toBe('contested');
      expect(e2?.status).toBe('contested');
    });

    it('does not flag entries with similarity < 0.3', () => {
      const id1 = insertEntry({
        content: 'the frontend uses React with TypeScript',
      });
      const id2 = insertEntry({
        content: 'database migrations run through Alembic',
      });

      const detected = scanForConflicts();
      expect(detected).toBe(0);
      expect(getEntry(id1)?.status).toBe('active');
      expect(getEntry(id2)?.status).toBe('active');
    });
  });

  // ── 3. Content normalization ─────────────────────────────────────────

  describe('normalizeContent', () => {
    it('converts relative dates to absolute YYYY-MM-DD format', () => {
      const refDate = '2025-03-15T10:00:00Z';
      const id = insertEntry({
        content: '昨天决定用 Redis 替换 Memcached',
        updatedAt: refDate,
      });

      const count = normalizeContent();
      expect(count).toBe(1);

      const entry = getEntry(id);
      // "昨天" relative to 2025-03-15 → 2025-03-14
      expect(entry?.content).toBe('2025-03-14决定用 Redis 替换 Memcached');
    });

    it('converts English relative dates', () => {
      const refDate = '2025-06-20T12:00:00Z';
      const id = insertEntry({
        content: 'yesterday we decided to use Redis',
        updatedAt: refDate,
      });

      const count = normalizeContent();
      expect(count).toBe(1);

      const entry = getEntry(id);
      expect(entry?.content).toBe('2025-06-19 we decided to use Redis');
    });
  });

  // ── 4. Seed protection ───────────────────────────────────────────────

  describe('seed protection', () => {
    it('does not merge seed entries', () => {
      const seedId = insertEntry({
        content: 'use Redis for caching session tokens and user preferences',
        sourceType: 'seed',
        confidence: 0.5,
      });
      const normalId = insertEntry({
        content: 'use Redis for caching session tokens and user preferences data',
        sourceType: 'session',
        confidence: 0.9,
      });

      const merged = mergeDuplicateEntries();
      // The seed entry should not be merged (getActiveNonSeedEntries excludes seeds)
      // Only the normal entry participates; with only 1 entry, no merge happens
      expect(getEntry(seedId)?.status).toBe('active');
      // normalId remains active because there's nothing to merge with (seed excluded)
      expect(getEntry(normalId)?.status).toBe('active');
      expect(merged).toBe(0);
    });

    it('does not flag seed entries as conflicting', () => {
      const seedId = insertEntry({
        content: 'deploy using Docker containers with automated CI pipeline on staging',
        sourceType: 'seed',
      });
      const normalId = insertEntry({
        content: 'deploy using Kubernetes pods with automated CI pipeline on production',
        sourceType: 'session',
      });

      const detected = scanForConflicts();
      // Seed is excluded from scanning, so no conflict even though content is similar
      expect(detected).toBe(0);
      expect(getEntry(seedId)?.status).toBe('active');
      expect(getEntry(normalId)?.status).toBe('active');
    });
  });

  // ── 5. Idempotency ───────────────────────────────────────────────────

  describe('idempotency', () => {
    it('second cleanup run produces 0 for merge/conflict/normalize counts', () => {
      // Insert entries that will be merged
      insertEntry({
        content: 'use Redis for caching session tokens and user preferences',
        confidence: 0.9,
      });
      insertEntry({
        content: 'use Redis for caching session tokens and user preferences data',
        confidence: 0.5,
      });

      // Insert entry with relative date
      insertEntry({
        content: '昨天决定用 Redis',
        updatedAt: '2025-03-15T10:00:00Z',
      });

      // First run: should process entries
      const stats1 = runKnowledgeCleanup();
      expect(stats1.merged).toBeGreaterThanOrEqual(1);
      expect(stats1.normalized).toBeGreaterThanOrEqual(1);

      // Second run: everything already processed → 0 changes
      const stats2 = runKnowledgeCleanup();
      expect(stats2.merged).toBe(0);
      expect(stats2.conflictsDetected).toBe(0);
      expect(stats2.normalized).toBe(0);
    });
  });
});
