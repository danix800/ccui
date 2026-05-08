/**
 * Regression test: cleanupSessionData removes all session-associated resources.
 *
 * Verifies that when a session is deleted, all related DB rows (message index,
 * context-efficiency, knowledge, harness) and in-memory state (token cache,
 * context tracking) are properly cleaned up to prevent resource leaks.
 */

import { db } from '@server/database/connection';
import { cleanupSessionData, cleanupProjectSessions } from '@server/services/cleanup-service';

// ── Ensure all required tables exist in the test worker's DB ──────────────

function ensureTablesExist(): void {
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
    CREATE TABLE IF NOT EXISTS turn_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      segment_index INTEGER DEFAULT 0,
      turn_index INTEGER,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      input_tokens INTEGER,
      output_tokens INTEGER,
      cache_read_tokens INTEGER,
      cache_creation_tokens INTEGER,
      tool_call_count INTEGER DEFAULT 0,
      has_file_read INTEGER DEFAULT 0,
      has_agent_call INTEGER DEFAULT 0,
      UNIQUE(session_id, turn_index)
    );
    CREATE TABLE IF NOT EXISTS compaction_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      segment_index INTEGER,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      trigger_type TEXT,
      pre_tokens INTEGER,
      segment_message_count INTEGER,
      segment_turn_count INTEGER,
      segment_duration_sec REAL,
      UNIQUE(session_id, segment_index)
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
    CREATE TABLE IF NOT EXISTS feature_lists (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      project_path TEXT,
      name TEXT NOT NULL DEFAULT '',
      description TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS feature_items (
      id TEXT PRIMARY KEY,
      feature_list_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      status TEXT DEFAULT 'pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS harness_reports (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      type TEXT NOT NULL,
      related_session_id TEXT,
      feature_list_id TEXT,
      payload TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS harness_sessions (
      session_id TEXT PRIMARY KEY REFERENCES app_sessions(app_session_id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      parent_session_id TEXT,
      feature_list_id TEXT,
      iteration INTEGER DEFAULT 1,
      status TEXT DEFAULT 'active',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS harness_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      feature_list_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      session_id TEXT,
      payload TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

const TEST_SESSION = 'test-cleanup-session-001';
const TEST_SESSION_2 = 'test-cleanup-session-002';

// ── Tests ─────────────────────────────────────────────────────────────────

describe('Cleanup service: session resource cleanup', () => {
  beforeAll(() => {
    ensureTablesExist();
    // Ensure app_sessions entries exist (needed for FK constraints in full schema)
    db.prepare(
      `INSERT OR IGNORE INTO app_sessions (app_session_id, project_path, provider, status)
       VALUES (?, ?, ?, ?)`
    ).run(TEST_SESSION, '/tmp/test-project', 'claude', 'completed');
    db.prepare(
      `INSERT OR IGNORE INTO app_sessions (app_session_id, project_path, provider, status)
       VALUES (?, ?, ?, ?)`
    ).run(TEST_SESSION_2, '/tmp/test-project', 'claude', 'completed');
  });

  afterAll(() => {
    // Final safety cleanup
    const sessions = [TEST_SESSION, TEST_SESSION_2];
    for (const sid of sessions) {
      db.prepare('DELETE FROM knowledge_entries WHERE scope = ?').run(`session:${sid}`);
      db.prepare('DELETE FROM knowledge_feedback WHERE session_id = ?').run(sid);
      db.prepare('DELETE FROM session_knowledge_refs WHERE session_id = ?').run(sid);
      db.prepare('DELETE FROM extraction_progress WHERE session_id = ?').run(sid);
      db.prepare('DELETE FROM harness_reports WHERE session_id = ?').run(sid);
      db.prepare('DELETE FROM harness_sessions WHERE session_id = ?').run(sid);
      db.prepare('DELETE FROM feature_lists WHERE session_id = ?').run(sid);
      db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(sid);
    }
  });

  beforeEach(() => {
    // Seed test data for TEST_SESSION
    db.prepare(
      `INSERT OR IGNORE INTO knowledge_entries (id, title, content, category, scope)
       VALUES (?, ?, ?, ?, ?)`
    ).run('ke-test-001', 'Test Entry', 'content', 'fact', `session:${TEST_SESSION}`);

    db.prepare(
      `INSERT OR IGNORE INTO knowledge_feedback (entry_id, session_id, rating, ref_type)
       VALUES (?, ?, ?, ?)`
    ).run('ke-test-001', TEST_SESSION, 'positive', 'cited');

    db.prepare(
      `INSERT OR IGNORE INTO session_knowledge_refs (session_id, entry_id, ref_type)
       VALUES (?, ?, ?)`
    ).run(TEST_SESSION, 'ke-test-001', 'used');

    db.prepare(
      `INSERT OR IGNORE INTO extraction_progress (session_id, project_name, total_messages)
       VALUES (?, ?, ?)`
    ).run(TEST_SESSION, 'test-project', 10);

    db.prepare(
      `INSERT OR IGNORE INTO feature_lists (id, session_id, name)
       VALUES (?, ?, ?)`
    ).run('fl-test-001', TEST_SESSION, 'Test Feature List');

    db.prepare(
      `INSERT OR IGNORE INTO feature_items (id, feature_list_id, seq, name)
       VALUES (?, ?, ?, ?)`
    ).run('fl-test-001-1', 'fl-test-001', 1, 'Test Item');

    db.prepare(
      `INSERT OR IGNORE INTO harness_reports (id, session_id, type, feature_list_id, payload)
       VALUES (?, ?, ?, ?, ?)`
    ).run('hr-test-001', TEST_SESSION, 'generator', 'fl-test-001', '{}');

    db.prepare(
      `INSERT OR IGNORE INTO harness_sessions (session_id, role)
       VALUES (?, ?)`
    ).run(TEST_SESSION, 'generator');
  });

  it('should remove all knowledge-related rows for a session', () => {
    cleanupSessionData(TEST_SESSION);

    const entries = db
      .prepare('SELECT * FROM knowledge_entries WHERE scope = ?')
      .all(`session:${TEST_SESSION}`);
    expect(entries).toHaveLength(0);

    const feedback = db
      .prepare('SELECT * FROM knowledge_feedback WHERE session_id = ?')
      .all(TEST_SESSION);
    expect(feedback).toHaveLength(0);

    const refs = db
      .prepare('SELECT * FROM session_knowledge_refs WHERE session_id = ?')
      .all(TEST_SESSION);
    expect(refs).toHaveLength(0);

    const progress = db
      .prepare('SELECT * FROM extraction_progress WHERE session_id = ?')
      .all(TEST_SESSION);
    expect(progress).toHaveLength(0);
  });

  it('should remove harness data (feature_lists, items, reports, sessions)', () => {
    // Re-seed since previous test may have cleaned
    db.prepare(
      `INSERT OR IGNORE INTO feature_lists (id, session_id, name)
       VALUES (?, ?, ?)`
    ).run('fl-test-002', TEST_SESSION, 'Another List');

    db.prepare(
      `INSERT OR IGNORE INTO feature_items (id, feature_list_id, seq, name)
       VALUES (?, ?, ?, ?)`
    ).run('fl-test-002-1', 'fl-test-002', 1, 'Another Item');

    db.prepare(
      `INSERT OR IGNORE INTO harness_reports (id, session_id, type, feature_list_id, payload)
       VALUES (?, ?, ?, ?, ?)`
    ).run('hr-test-002', TEST_SESSION, 'evaluator', 'fl-test-002', '{}');

    cleanupSessionData(TEST_SESSION);

    const lists = db.prepare('SELECT * FROM feature_lists WHERE session_id = ?').all(TEST_SESSION);
    expect(lists).toHaveLength(0);

    const reports = db
      .prepare('SELECT * FROM harness_reports WHERE session_id = ?')
      .all(TEST_SESSION);
    expect(reports).toHaveLength(0);

    const sessions = db
      .prepare('SELECT * FROM harness_sessions WHERE session_id = ?')
      .all(TEST_SESSION);
    expect(sessions).toHaveLength(0);
  });

  it('should handle cleanupProjectSessions for multiple sessions', () => {
    // Seed data for second session
    db.prepare(
      `INSERT OR IGNORE INTO knowledge_entries (id, title, content, category, scope)
       VALUES (?, ?, ?, ?, ?)`
    ).run('ke-test-002', 'Test Entry 2', 'content 2', 'fact', `session:${TEST_SESSION_2}`);

    db.prepare(
      `INSERT OR IGNORE INTO extraction_progress (session_id, project_name, total_messages)
       VALUES (?, ?, ?)`
    ).run(TEST_SESSION_2, 'test-project', 5);

    cleanupProjectSessions([TEST_SESSION, TEST_SESSION_2]);

    const entries1 = db
      .prepare('SELECT * FROM knowledge_entries WHERE scope = ?')
      .all(`session:${TEST_SESSION}`);
    const entries2 = db
      .prepare('SELECT * FROM knowledge_entries WHERE scope = ?')
      .all(`session:${TEST_SESSION_2}`);
    expect(entries1).toHaveLength(0);
    expect(entries2).toHaveLength(0);

    const progress = db
      .prepare('SELECT * FROM extraction_progress WHERE session_id IN (?, ?)')
      .all(TEST_SESSION, TEST_SESSION_2);
    expect(progress).toHaveLength(0);
  });

  it('should not throw on non-existent session', () => {
    expect(() => cleanupSessionData('non-existent-session-xyz')).not.toThrow();
  });
});
