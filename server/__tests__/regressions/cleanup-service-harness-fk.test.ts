/**
 * Regression test: cleanupSessionData must delete harness child rows
 * before parent feature_lists to avoid FK violations.
 *
 * Production bug (logs):
 *   [WARN] [cleanup-service] Failed to clean up harness data for session
 *     err=FOREIGN KEY constraint failed
 *
 * Root cause: `feature_lists` was deleted while `harness_sessions` rows
 * belonging to *child* Generator sessions still referenced it
 * (init.sql: harness_sessions.feature_list_id REFERENCES feature_lists(id)
 *  with NO ACTION). The error was swallowed by try/catch, leaving the
 * full harness tree as orphan rows.
 */

import { db } from '@server/database/connection';
import { cleanupSessionData } from '@server/services/cleanup-service';

// ── Ensure tables exist with the SAME FK semantics as production init.sql ──
// In the test process the DB is a fresh file (no server initialization);
// these CREATE TABLE IF NOT EXISTS statements either create the schema or
// are no-ops if the existing-suite already created compatible tables.
function ensureSchema(): void {
  // app_sessions is the FK target for harness_sessions.session_id (ON DELETE CASCADE)
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_sessions (
      app_session_id TEXT PRIMARY KEY,
      project_path TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'claude',
      provider_session_id TEXT,
      status TEXT DEFAULT 'idle',
      title TEXT,
      summary TEXT,
      message_count INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_activity DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS feature_lists (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      project_path TEXT,
      name TEXT NOT NULL DEFAULT '',
      description TEXT,
      deleted_at DATETIME DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS feature_items (
      id TEXT PRIMARY KEY,
      feature_list_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      status TEXT DEFAULT 'pending',
      deleted_at DATETIME DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // The FK-bearing tables MUST be created here (or matching definition exists already).
  // If a previous suite created them WITHOUT the FK clause, we cannot reproduce the bug.
  // Detect that condition and re-create.
  const harnessReportsSql = (
    db
      .prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='harness_reports'`)
      .get() as { sql?: string } | undefined
  )?.sql;
  if (!harnessReportsSql || !harnessReportsSql.includes('REFERENCES feature_lists')) {
    db.exec('DROP TABLE IF EXISTS harness_reports');
    db.exec(`
      CREATE TABLE harness_reports (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        type TEXT NOT NULL,
        related_session_id TEXT,
        feature_list_id TEXT REFERENCES feature_lists(id),
        payload TEXT NOT NULL,
        recommendation TEXT,
        deleted_at DATETIME DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);
  }

  const harnessSessionsSql = (
    db
      .prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='harness_sessions'`)
      .get() as { sql?: string } | undefined
  )?.sql;
  if (
    !harnessSessionsSql ||
    !harnessSessionsSql.includes('REFERENCES feature_lists') ||
    !harnessSessionsSql.includes('REFERENCES app_sessions')
  ) {
    db.exec('DROP TABLE IF EXISTS harness_sessions');
    db.exec(`
      CREATE TABLE harness_sessions (
        session_id TEXT PRIMARY KEY REFERENCES app_sessions(app_session_id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        parent_session_id TEXT,
        feature_list_id TEXT REFERENCES feature_lists(id),
        iteration INTEGER DEFAULT 1,
        assigned_items TEXT DEFAULT NULL,
        status TEXT DEFAULT 'active',
        sub_worktree_path TEXT DEFAULT NULL,
        sub_branch_name TEXT DEFAULT NULL,
        deleted_at DATETIME DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS harness_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      feature_list_id TEXT NOT NULL REFERENCES feature_lists(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      session_id TEXT,
      payload TEXT,
      deleted_at DATETIME DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS harness_dependencies (
      id TEXT PRIMARY KEY,
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      depends_on_type TEXT NOT NULL,
      depends_on_id TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      on_resolve TEXT DEFAULT 'notify',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      deleted_at DATETIME DEFAULT NULL,
      UNIQUE(source_id, depends_on_id)
    );
    CREATE TABLE IF NOT EXISTS knowledge_entries (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'fact',
      scope TEXT NOT NULL DEFAULT 'global',
      tags TEXT DEFAULT '[]',
      confidence REAL DEFAULT 0.7,
      source_type TEXT DEFAULT 'session',
      source_tool TEXT,
      source_id TEXT,
      evidence TEXT DEFAULT '[]',
      supersedes TEXT DEFAULT '[]',
      deprecated_at DATETIME DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS knowledge_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      rating TEXT NOT NULL,
      ref_type TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS session_knowledge_refs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      entry_id TEXT NOT NULL,
      ref_type TEXT DEFAULT 'used',
      client_message_id TEXT,
      cleared_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS extraction_progress (
      session_id TEXT NOT NULL,
      project_name TEXT NOT NULL,
      total_messages INTEGER DEFAULT 0,
      extracted_count INTEGER DEFAULT 0,
      skipped_count INTEGER DEFAULT 0,
      last_processed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(session_id, project_name)
    );
  `);
}

const PARENT_SESSION = 'test-fk-parent-001';
const CHILD_SESSION = 'test-fk-child-001';
const FL_ID = 'fl-test-fk-001';
const ITEM_ID = 'fi-test-fk-001-1';

function seed(): void {
  const insSession = db.prepare(
    `INSERT OR IGNORE INTO app_sessions (app_session_id, project_path, provider, status)
     VALUES (?, ?, ?, ?)`
  );
  insSession.run(PARENT_SESSION, '/tmp/test-project', 'claude', 'completed');
  insSession.run(CHILD_SESSION, '/tmp/test-project', 'claude', 'completed');

  db.prepare(`INSERT OR IGNORE INTO feature_lists (id, session_id, name) VALUES (?, ?, ?)`).run(
    FL_ID,
    PARENT_SESSION,
    'Test FL'
  );

  db.prepare(
    `INSERT OR IGNORE INTO feature_items (id, feature_list_id, seq, name) VALUES (?, ?, ?, ?)`
  ).run(ITEM_ID, FL_ID, 1, 'Test Item');

  db.prepare(
    `INSERT INTO harness_events (feature_list_id, event_type, session_id, payload)
     VALUES (?, ?, ?, ?)`
  ).run(FL_ID, 'planner_decomposed', PARENT_SESSION, '{}');

  db.prepare(
    `INSERT OR IGNORE INTO harness_sessions (session_id, role, feature_list_id)
     VALUES (?, ?, ?)`
  ).run(PARENT_SESSION, 'planner', FL_ID);

  // KEY: child's row points at the parent's FL — the NO-ACTION FK breaker.
  db.prepare(
    `INSERT OR IGNORE INTO harness_sessions (session_id, role, parent_session_id, feature_list_id)
     VALUES (?, ?, ?, ?)`
  ).run(CHILD_SESSION, 'generator', PARENT_SESSION, FL_ID);

  db.prepare(
    `INSERT OR IGNORE INTO harness_reports (id, session_id, type, feature_list_id, payload)
     VALUES (?, ?, ?, ?, ?)`
  ).run('hr-test-fk-001', PARENT_SESSION, 'generator', FL_ID, '{}');
  db.prepare(
    `INSERT OR IGNORE INTO harness_reports (id, session_id, type, feature_list_id, payload)
     VALUES (?, ?, ?, ?, ?)`
  ).run('hr-test-fk-002', CHILD_SESSION, 'evaluator', FL_ID, '{}');
}

function purge(): void {
  // Disable FK temporarily so cleanup is independent of delete order.
  db.pragma('foreign_keys = OFF');
  try {
    db.prepare('DELETE FROM harness_events WHERE feature_list_id = ?').run(FL_ID);
    db.prepare('DELETE FROM feature_items WHERE feature_list_id = ?').run(FL_ID);
    db.prepare('DELETE FROM harness_reports WHERE feature_list_id = ?').run(FL_ID);
    db.prepare(
      'DELETE FROM harness_sessions WHERE feature_list_id = ? OR session_id IN (?, ?)'
    ).run(FL_ID, PARENT_SESSION, CHILD_SESSION);
    db.prepare('DELETE FROM feature_lists WHERE id = ?').run(FL_ID);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id IN (?, ?)').run(
      PARENT_SESSION,
      CHILD_SESSION
    );
  } finally {
    db.pragma('foreign_keys = ON');
  }
}

describe('Cleanup service: FK ordering for harness data', () => {
  beforeAll(() => {
    ensureSchema();
    // better-sqlite3 turns foreign_keys on by default, but be explicit.
    db.pragma('foreign_keys = ON');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  beforeEach(() => {
    purge();
    seed();
  });

  afterAll(() => {
    purge();
  });

  it('removes child Generator harness_sessions before parent feature_list (no FK violation)', () => {
    // Sanity: seed succeeded.
    expect(db.prepare('SELECT id FROM feature_lists WHERE id = ?').get(FL_ID)).toBeTruthy();
    expect(
      db.prepare('SELECT session_id FROM harness_sessions WHERE session_id = ?').get(CHILD_SESSION)
    ).toBeTruthy();
    expect(
      db.prepare('SELECT id FROM harness_reports WHERE feature_list_id = ?').get(FL_ID)
    ).toBeTruthy();

    expect(() => cleanupSessionData(PARENT_SESSION)).not.toThrow();

    // After cleanup: every harness row tied to the parent's FL must be gone.
    expect(db.prepare('SELECT id FROM feature_lists WHERE id = ?').get(FL_ID)).toBeUndefined();
    expect(
      db.prepare('SELECT id FROM feature_items WHERE feature_list_id = ?').get(FL_ID)
    ).toBeUndefined();
    expect(
      db.prepare('SELECT id FROM harness_events WHERE feature_list_id = ?').get(FL_ID)
    ).toBeUndefined();
    expect(
      db.prepare('SELECT id FROM harness_reports WHERE feature_list_id = ?').get(FL_ID)
    ).toBeUndefined();

    // The child Generator's harness_sessions row was the FK culprit — must be gone.
    expect(
      db.prepare('SELECT session_id FROM harness_sessions WHERE session_id = ?').get(CHILD_SESSION)
    ).toBeUndefined();
    expect(
      db.prepare('SELECT session_id FROM harness_sessions WHERE session_id = ?').get(PARENT_SESSION)
    ).toBeUndefined();
  });
});
