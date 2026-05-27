/**
 * Integration tests for Phase 2 knowledge consolidation:
 * - Basic clustering → pattern extraction
 * - dry_run mode (no entries created)
 * - Recursion guard (consolidation entries excluded)
 * - Not enough entries → empty result
 * - NO_PATTERN LLM response → no entries created
 */

import { jest, describe, it, expect, beforeAll, afterEach, afterAll } from '@jest/globals';

import { db } from '@server/database/connection';
import { consolidateKnowledge } from '@server/services/knowledge-consolidation';

// ── Schema bootstrap ──────────────────────────────────────────────────
// Ensure all required tables/columns exist in the test DB.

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
    ['project_id', 'ALTER TABLE knowledge_entries ADD COLUMN project_id TEXT'],
    ['branch', 'ALTER TABLE knowledge_entries ADD COLUMN branch TEXT'],
    ['source_id', 'ALTER TABLE knowledge_entries ADD COLUMN source_id TEXT'],
    ['source_tool', 'ALTER TABLE knowledge_entries ADD COLUMN source_tool TEXT'],
    ['evidence', "ALTER TABLE knowledge_entries ADD COLUMN evidence TEXT DEFAULT '[]'"],
  ];

  for (const [col, ddl] of migrations) {
    if (!cols.includes(col)) {
      db.exec(ddl);
    }
  }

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
      value REAL NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(snapshot_date, metric_key)
    );
  `);
}

// ── Test helpers ──────────────────────────────────────────────────────

const PREFIX = 'consol-test-';
let nextId = 0;
function testId(): string {
  return `${PREFIX}${++nextId}`;
}

function insertEntry(overrides: {
  id?: string;
  content: string;
  title?: string;
  scope?: string;
  category?: string;
  confidence?: number;
  sourceType?: string;
  tags?: string[];
}): string {
  const id = overrides.id ?? testId();
  db.prepare(
    `INSERT INTO knowledge_entries
      (id, content, title, scope, category, confidence, source_type, updated_at, tags, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    overrides.content,
    overrides.title ?? '',
    overrides.scope ?? 'global',
    overrides.category ?? 'fact',
    overrides.confidence ?? 0.7,
    overrides.sourceType ?? 'session',
    new Date().toISOString(),
    JSON.stringify(overrides.tags ?? []),
    'active'
  );
  return id;
}

function cleanup(): void {
  db.prepare('DELETE FROM knowledge_entries WHERE id LIKE ?').run(PREFIX + '%');
  db.prepare('DELETE FROM knowledge_events WHERE metadata LIKE ?').run('%' + PREFIX + '%');
  // Also clean consolidation-created entries from this test run
  db.prepare(
    "DELETE FROM knowledge_entries WHERE source_type = 'consolidation' AND id NOT LIKE ?"
  ).run(PREFIX + '%');
}

// ── Fetch mock helper ────────────────────────────────────────────────

const originalFetch = global.fetch;

function mockFetchResponse(body: unknown, status = 200): void {
  global.fetch = jest.fn<typeof fetch>().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response);
}

function restoreFetch(): void {
  global.fetch = originalFetch;
}

// ── Tests ────────────────────────────────────────────────────────────

describe('Knowledge consolidation (Phase 2)', () => {
  const ORIGINAL_API_KEY = process.env.ANTHROPIC_API_KEY;

  beforeAll(() => {
    ensureSchema();
    // Set a dummy API key so LLM calls are attempted (we mock fetch)
    process.env.ANTHROPIC_API_KEY = 'test-key-for-consolidation';
  });

  afterEach(() => {
    cleanup();
    restoreFetch();
  });

  afterAll(() => {
    cleanup();
    // Restore original env
    if (ORIGINAL_API_KEY) {
      process.env.ANTHROPIC_API_KEY = ORIGINAL_API_KEY;
    } else {
      delete process.env.ANTHROPIC_API_KEY;
    }
  });

  // ── 1. Basic clustering → pattern creation ─────────────────────────

  it('clusters entries with shared tags and creates a pattern', async () => {
    // Insert 5 entries with 2+ shared tags → should form a cluster
    const sharedTags = ['caching', 'performance', 'redis'];
    for (let i = 0; i < 5; i++) {
      insertEntry({
        content: `Redis caching pattern ${i}: use TTL-based invalidation for ${i}`,
        title: `Redis pattern ${i}`,
        tags: sharedTags,
      });
    }

    // Mock LLM to return a pattern
    mockFetchResponse({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            title: 'Redis Caching Best Practice',
            content: 'Use TTL-based cache invalidation with Redis for consistent performance.',
          }),
        },
      ],
    });

    const result = await consolidateKnowledge({ minEntries: 3 });

    expect(result.clustersFound).toBeGreaterThanOrEqual(1);
    expect(result.patternsCreated).toBeGreaterThanOrEqual(1);
    expect(result.patterns.length).toBeGreaterThanOrEqual(1);

    // Verify pattern was saved in DB
    const pattern = result.patterns[0];
    expect(pattern.title).toBe('Redis Caching Best Practice');
    expect(pattern.sourceIds.length).toBeGreaterThanOrEqual(3);

    // Verify the created entry exists in DB with sourceType='consolidation'
    const created = db
      .prepare(
        "SELECT * FROM knowledge_entries WHERE source_type = 'consolidation' AND category = 'pattern'"
      )
      .all() as Array<Record<string, unknown>>;
    expect(created.length).toBeGreaterThanOrEqual(1);
    expect(created[0].source_type).toBe('consolidation');

    // Verify consolidation event was recorded
    const events = db
      .prepare("SELECT * FROM knowledge_events WHERE event_type = 'consolidation'")
      .all() as Array<Record<string, unknown>>;
    expect(events.length).toBeGreaterThanOrEqual(1);
  });

  // ── 2. dry_run → no entries created ────────────────────────────────

  it('dry_run mode does not create entries', async () => {
    const sharedTags = ['testing', 'integration', 'ci'];
    for (let i = 0; i < 5; i++) {
      insertEntry({
        content: `CI integration testing approach ${i}: run unit tests before deploy`,
        title: `CI testing ${i}`,
        tags: sharedTags,
      });
    }

    mockFetchResponse({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            title: 'CI Testing Pattern',
            content: 'Always run unit tests before deployment in CI pipeline.',
          }),
        },
      ],
    });

    const countBefore = (
      db
        .prepare(
          "SELECT COUNT(*) as cnt FROM knowledge_entries WHERE source_type = 'consolidation'"
        )
        .get() as { cnt: number }
    ).cnt;

    const result = await consolidateKnowledge({ minEntries: 3, dryRun: true });

    expect(result.patternsCreated).toBeGreaterThanOrEqual(1);

    // No new entries should exist
    const countAfter = (
      db
        .prepare(
          "SELECT COUNT(*) as cnt FROM knowledge_entries WHERE source_type = 'consolidation'"
        )
        .get() as { cnt: number }
    ).cnt;
    expect(countAfter).toBe(countBefore);

    // No consolidation events should be recorded
    const events = db
      .prepare("SELECT * FROM knowledge_events WHERE event_type = 'consolidation'")
      .all();
    expect(events.length).toBe(0);
  });

  // ── 3. Recursion guard → consolidation entries excluded ────────────

  it('does not re-consolidate consolidation-sourced entries', async () => {
    const sharedTags = ['api', 'design', 'rest'];
    // Insert 3 normal entries
    for (let i = 0; i < 3; i++) {
      insertEntry({
        content: `REST API design principle ${i}: use proper HTTP methods`,
        title: `REST design ${i}`,
        tags: sharedTags,
      });
    }
    // Insert 2 consolidation-sourced entries with same tags
    for (let i = 0; i < 2; i++) {
      insertEntry({
        content: `Consolidated REST pattern ${i}: always version your APIs`,
        title: `Consolidated REST ${i}`,
        tags: sharedTags,
        sourceType: 'consolidation',
      });
    }

    mockFetchResponse({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            title: 'REST API Design',
            content: 'Use proper HTTP methods and version your APIs.',
          }),
        },
      ],
    });

    const result = await consolidateKnowledge({ minEntries: 3 });

    // Only the 3 non-consolidation entries should be used
    // They share 3 tags, so they form a cluster of size 3
    if (result.patternsCreated > 0) {
      for (const pattern of result.patterns) {
        // Verify none of the source IDs are consolidation entries
        for (const sourceId of pattern.sourceIds) {
          const entry = db
            .prepare('SELECT source_type FROM knowledge_entries WHERE id = ?')
            .get(sourceId) as { source_type: string } | undefined;
          expect(entry?.source_type).not.toBe('consolidation');
        }
      }
    }
  });

  // ── 4. Not enough entries → empty result ───────────────────────────

  it('returns empty when entries are fewer than minEntries', async () => {
    // Insert only 2 entries (below default minEntries=5)
    insertEntry({
      content: 'Single entry about deployment',
      title: 'Deploy',
      tags: ['deploy'],
    });
    insertEntry({
      content: 'Another entry about deployment',
      title: 'Deploy 2',
      tags: ['deploy'],
    });

    const result = await consolidateKnowledge();

    expect(result.clustersFound).toBe(0);
    expect(result.patternsCreated).toBe(0);
    expect(result.patterns).toEqual([]);
  });

  // ── 5. NO_PATTERN → no entry created ──────────────────────────────

  it('does not create an entry when LLM responds NO_PATTERN', async () => {
    const sharedTags = ['logging', 'observability', 'monitoring'];
    for (let i = 0; i < 5; i++) {
      insertEntry({
        content: `Logging practice ${i}: log at appropriate level`,
        title: `Logging ${i}`,
        tags: sharedTags,
      });
    }

    // Mock LLM to return NO_PATTERN
    mockFetchResponse({
      content: [{ type: 'text', text: 'NO_PATTERN' }],
    });

    const result = await consolidateKnowledge({ minEntries: 3 });

    expect(result.clustersFound).toBeGreaterThanOrEqual(1);
    expect(result.patternsCreated).toBe(0);
    expect(result.patterns).toEqual([]);

    // No consolidation entries should exist
    const created = db
      .prepare("SELECT COUNT(*) as cnt FROM knowledge_entries WHERE source_type = 'consolidation'")
      .get() as { cnt: number };
    expect(created.cnt).toBe(0);
  });
});
