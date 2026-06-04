/**
 * Tests for extended fields on appSessionDb.searchSessions:
 *   - last_user_message (subquery from message_index, truncated to 120 chars)
 *   - branch            (resolved via getBranch() per project)
 *
 * Uses the worker's own DB connection (server/database/auth.db). The tables we
 * need (`app_sessions`, `message_index`) are created via `CREATE TABLE IF NOT
 * EXISTS` so the test is self-contained without requiring the test server's
 * full schema initialization.
 */

import { describe, it, expect, jest, beforeAll, beforeEach } from '@jest/globals';

import { db } from '@server/database/connection';

// ── Mock getBranch (ESM dynamic mock) ────────────────────────────────────
jest.unstable_mockModule('@server/utils/git-branch-cache', () => ({
  getBranch: (projectPath: string) =>
    projectPath === '/repo/a' ? 'main' : projectPath === '/repo/b' ? 'feature/x' : null,
  _resetBranchCacheForTests: () => {},
}));

// Dynamic import AFTER mock so searchSessions sees the mocked getBranch.
const { appSessionDb } = await import('@server/database/app-sessions');

function ensureTablesExist(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_sessions (
        app_session_id TEXT PRIMARY KEY,
        project_path TEXT NOT NULL,
        provider TEXT NOT NULL DEFAULT 'claude',
        provider_session_id TEXT,
        title TEXT,
        summary TEXT,
        status TEXT,
        message_count INTEGER DEFAULT 0,
        input_tokens INTEGER DEFAULT 0,
        output_tokens INTEGER DEFAULT 0,
        cache_read_tokens INTEGER DEFAULT 0,
        cache_creation_tokens INTEGER DEFAULT 0,
        total_tokens INTEGER DEFAULT 0,
        cost_usd REAL DEFAULT 0,
        model TEXT,
        last_activity DATETIME DEFAULT CURRENT_TIMESTAMP,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS message_index (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        project_path TEXT NOT NULL,
        message_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        tool_calls TEXT,
        created_at DATETIME NOT NULL,
        indexed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(session_id, message_id)
    );
  `);
}

const TEST_PROJECT_PREFIX = '/repo/';

function clearTestData(): void {
  // Drop FTS sync triggers (if any) so deletes don't fail on missing FTS tables.
  db.exec('DROP TRIGGER IF EXISTS message_index_ad');
  db.prepare('DELETE FROM message_index WHERE project_path LIKE ?').run(`${TEST_PROJECT_PREFIX}%`);
  db.prepare('DELETE FROM app_sessions WHERE project_path LIKE ?').run(`${TEST_PROJECT_PREFIX}%`);
}

function seed(): void {
  clearTestData();

  // Use far-future last_activity dates so test rows always win the
  // `ORDER BY last_activity DESC LIMIT 10` ranking in searchSessions,
  // regardless of how many sessions jest.globalSetup seeds with
  // CURRENT_TIMESTAMP. Relative ordering between test rows is preserved.
  const insertSession = db.prepare(
    `INSERT INTO app_sessions (app_session_id, project_path, provider, provider_session_id, summary, message_count, last_activity)
     VALUES (?, ?, 'claude', ?, ?, 0, ?)`
  );
  insertSession.run('app-a1', '/repo/a', 'prov-a1', 'session A older', '9999-12-01T10:00:00Z');
  insertSession.run('app-a2', '/repo/a', 'prov-a2', 'session A newer', '9999-12-04T10:00:00Z');
  insertSession.run('app-b1', '/repo/b', 'prov-b1', 'session B', '9999-12-03T10:00:00Z');

  const insertMsg = db.prepare(
    `INSERT INTO message_index (session_id, project_path, message_id, role, content, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  // app-a2 has multiple user msgs; the LATEST should win.
  insertMsg.run('prov-a2', '/repo/a', 'm1', 'user', 'first user msg', '2026-06-04T09:00:00Z');
  insertMsg.run('prov-a2', '/repo/a', 'm2', 'assistant', 'reply', '2026-06-04T09:30:00Z');
  insertMsg.run('prov-a2', '/repo/a', 'm3', 'user', 'most recent user msg', '2026-06-04T09:45:00Z');
  // app-a1 has no messages.
  // app-b1 has a single user msg.
  insertMsg.run('prov-b1', '/repo/b', 'm4', 'user', 'hi from B', '2026-06-03T09:45:00Z');
}

describe('appSessionDb.searchSessions extended fields', () => {
  beforeAll(ensureTablesExist);
  beforeEach(seed);

  it('returns last_user_message from the most recent user message', () => {
    const rows = appSessionDb.searchSessions('', { limit: 10 });
    const a2 = rows.find((r) => r.app_session_id === 'app-a2');
    expect(a2?.last_user_message).toBe('most recent user msg');
  });

  it('returns null last_user_message for sessions with no user messages', () => {
    const rows = appSessionDb.searchSessions('', { limit: 10 });
    const a1 = rows.find((r) => r.app_session_id === 'app-a1');
    expect(a1?.last_user_message).toBeNull();
  });

  it('truncates last_user_message to 120 chars server-side', () => {
    const insertMsg = db.prepare(
      `INSERT INTO message_index (session_id, project_path, message_id, role, content, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const longText = 'x'.repeat(300);
    insertMsg.run('prov-a2', '/repo/a', 'm-long', 'user', longText, '2026-06-04T10:00:00Z');

    const rows = appSessionDb.searchSessions('', { limit: 10 });
    const a2 = rows.find((r) => r.app_session_id === 'app-a2');
    expect(a2?.last_user_message?.length).toBe(120);
  });

  it('returns branch from getBranch()', () => {
    const rows = appSessionDb.searchSessions('', { limit: 10 });
    const a2 = rows.find((r) => r.app_session_id === 'app-a2');
    const b1 = rows.find((r) => r.app_session_id === 'app-b1');
    expect(a2?.branch).toBe('main');
    expect(b1?.branch).toBe('feature/x');
  });

  it('returns null branch when project is not a git repo', () => {
    db.prepare(
      `INSERT INTO app_sessions (app_session_id, project_path, provider, provider_session_id, summary, message_count, last_activity)
       VALUES ('app-c1', '/repo/c', 'claude', 'prov-c1', 'session C', 0, '9999-12-02T10:00:00Z')`
    ).run();

    const rows = appSessionDb.searchSessions('', { limit: 10 });
    const c1 = rows.find((r) => r.app_session_id === 'app-c1');
    expect(c1?.branch).toBeNull();
  });

  it('orders preferProjectPath rows first, by recency within each tier', () => {
    const rows = appSessionDb
      .searchSessions('', { limit: 10, preferProjectPath: '/repo/b' })
      .filter((r) => r.project_path.startsWith(TEST_PROJECT_PREFIX));
    expect(rows.map((r) => r.app_session_id)).toEqual(['app-b1', 'app-a2', 'app-a1']);
  });
});
