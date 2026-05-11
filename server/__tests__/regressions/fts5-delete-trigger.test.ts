/**
 * Regression test: FTS5 "SQL logic error" on session/project deletion.
 *
 * The old FTS5 delete triggers used the "delete command" pattern:
 *   INSERT INTO fts(fts,...) VALUES('delete', old.rowid, old.content...)
 * which requires exact content match. If the FTS index is out of sync
 * (tokenizer migration, partial rebuild), it throws "SQL logic error"
 * and blocks project deletion entirely.
 *
 * Fix: standalone FTS5 tables now use `DELETE FROM fts WHERE rowid = old.rowid`.
 * This test verifies:
 *   1. Normal delete works with the fixed trigger
 *   2. Recovery path works when trigger is broken (simulated)
 *   3. Startup trigger repair detects and fixes legacy triggers
 */

import { db } from '@server/database/connection';
import { messageIndexDb } from '@server/database/sessions';

// ── Helpers ──────────────────────────────────────────────────────────────────

const TEST_SESSION = 'test-fts5-regression-001';
const TEST_SESSION_2 = 'test-fts5-regression-002';
const TEST_PROJECT = '/tmp/test-fts5-project';

function ensureGoodTrigger(): void {
  db.exec(`
    DROP TRIGGER IF EXISTS message_index_ad;
    CREATE TRIGGER message_index_ad AFTER DELETE ON message_index BEGIN
      DELETE FROM messages_fts WHERE rowid = old.rowid;
    END;
  `);
}

function forceClean(sessionId: string): void {
  // Drop the delete trigger temporarily so we can clean without trigger errors
  db.exec('DROP TRIGGER IF EXISTS message_index_ad');
  db.prepare('DELETE FROM message_index WHERE session_id = ?').run(sessionId);
  db.prepare('DELETE FROM index_status WHERE session_id = ?').run(sessionId);
  try {
    db.prepare('DELETE FROM messages_fts WHERE session_id = ?').run(sessionId);
  } catch {
    // FTS may not have entries
  }
  // Restore the good trigger
  ensureGoodTrigger();
}

function seedTestData(sessionId: string): void {
  // Force clean first to ensure no stale data
  forceClean(sessionId);
  // Insert test rows — triggers will populate FTS
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO message_index (session_id, project_path, message_id, role, content, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(sessionId, TEST_PROJECT, `${sessionId}-msg-1`, 'human', 'Hello world', now);
  db.prepare(
    `INSERT INTO message_index (session_id, project_path, message_id, role, content, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(sessionId, TEST_PROJECT, `${sessionId}-msg-2`, 'assistant', 'Hi there', now);
  db.prepare(
    `INSERT OR IGNORE INTO index_status (project_path, session_id, status)
     VALUES (?, ?, ?)`
  ).run(TEST_PROJECT, sessionId, 'completed');
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('FTS5 delete trigger regression', () => {
  beforeEach(() => {
    // Always ensure the good trigger is in place at start of each test
    ensureGoodTrigger();
  });

  afterEach(() => {
    forceClean(TEST_SESSION);
    forceClean(TEST_SESSION_2);
  });

  describe('deleteSessionIndex with fixed trigger', () => {
    it('should delete session index entries without FTS5 errors', () => {
      seedTestData(TEST_SESSION);

      // Verify data exists
      const before = db
        .prepare('SELECT * FROM message_index WHERE session_id = ?')
        .all(TEST_SESSION);
      expect(before.length).toBeGreaterThan(0);

      // Delete using the production code path
      const result = messageIndexDb.deleteSessionIndex(TEST_SESSION);
      expect(result).toBe(true);

      // Verify data is gone
      const after = db
        .prepare('SELECT * FROM message_index WHERE session_id = ?')
        .all(TEST_SESSION);
      expect(after).toHaveLength(0);

      const statusAfter = db
        .prepare('SELECT * FROM index_status WHERE session_id = ?')
        .all(TEST_SESSION);
      expect(statusAfter).toHaveLength(0);
    });

    it('should also remove FTS entries when trigger fires on delete', () => {
      seedTestData(TEST_SESSION);

      // Verify FTS entries were created by the insert trigger
      const ftsBefore = db
        .prepare('SELECT * FROM messages_fts WHERE session_id = ?')
        .all(TEST_SESSION);
      expect(ftsBefore.length).toBeGreaterThan(0);

      // Delete via the production path
      messageIndexDb.deleteSessionIndex(TEST_SESSION);

      // FTS entries should also be gone (trigger fired)
      const ftsAfter = db
        .prepare('SELECT * FROM messages_fts WHERE session_id = ?')
        .all(TEST_SESSION);
      expect(ftsAfter).toHaveLength(0);
    });
  });

  describe('deleteSessionIndex FTS5 recovery path', () => {
    it('should recover when delete trigger causes SQL logic error', () => {
      seedTestData(TEST_SESSION);

      // Replace the good trigger with the old fragile "delete command" trigger
      db.exec('DROP TRIGGER IF EXISTS message_index_ad');
      db.exec(`
        CREATE TRIGGER message_index_ad AFTER DELETE ON message_index BEGIN
          INSERT INTO messages_fts(messages_fts, rowid, session_id, project_path, message_id, role, content)
            VALUES ('delete', old.rowid, old.session_id, old.project_path, old.message_id, old.role, old.content);
        END;
      `);

      // Corrupt FTS by clearing it — now the delete-command will fail because
      // the content that the trigger tries to "delete" doesn't exist in FTS
      db.prepare('DELETE FROM messages_fts WHERE session_id = ?').run(TEST_SESSION);

      // Now deleteSessionIndex should hit the SQL logic error from the trigger
      // and use the recovery path
      const result = messageIndexDb.deleteSessionIndex(TEST_SESSION);
      expect(result).toBe(true);

      // Verify data is cleaned up
      const after = db
        .prepare('SELECT * FROM message_index WHERE session_id = ?')
        .all(TEST_SESSION);
      expect(after).toHaveLength(0);

      // Verify the trigger was recreated with the fixed version
      const trigger = db
        .prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='message_index_ad'")
        .get() as { sql: string } | undefined;
      expect(trigger?.sql).toBeDefined();
      expect(trigger!.sql).not.toContain("VALUES ('delete'");
      expect(trigger!.sql).toContain('DELETE FROM messages_fts');
    });
  });

  describe('startup trigger repair', () => {
    it('should detect and fix legacy delete-command triggers', () => {
      // Install a legacy trigger
      db.exec('DROP TRIGGER IF EXISTS message_index_ad');
      db.exec(`
        CREATE TRIGGER message_index_ad AFTER DELETE ON message_index BEGIN
          INSERT INTO messages_fts(messages_fts, rowid, session_id, project_path, message_id, role, content)
            VALUES ('delete', old.rowid, old.session_id, old.project_path, old.message_id, old.role, old.content);
        END;
      `);

      // Verify it's the old pattern
      const beforeFix = db
        .prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='message_index_ad'")
        .get() as { sql: string };
      expect(beforeFix.sql).toContain("'delete'");

      // Run the repair logic (same as in connection.ts startup)
      const adTrigger = db
        .prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='message_index_ad'")
        .get() as { sql: string } | undefined;
      if (adTrigger?.sql && adTrigger.sql.includes("'delete'")) {
        db.exec(`
          DROP TRIGGER IF EXISTS message_index_ad;
          CREATE TRIGGER message_index_ad AFTER DELETE ON message_index BEGIN
            DELETE FROM messages_fts WHERE rowid = old.rowid;
          END;
          DROP TRIGGER IF EXISTS message_index_au;
          CREATE TRIGGER message_index_au AFTER UPDATE ON message_index BEGIN
            DELETE FROM messages_fts WHERE rowid = old.rowid;
            INSERT INTO messages_fts(rowid, session_id, project_path, message_id, role, content)
              VALUES (new.rowid, new.session_id, new.project_path, new.message_id, new.role, new.content);
          END;
        `);
      }

      // Verify the trigger is now fixed
      const afterFix = db
        .prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='message_index_ad'")
        .get() as { sql: string };
      expect(afterFix.sql).not.toContain("VALUES ('delete'");
      expect(afterFix.sql).toContain('DELETE FROM messages_fts');

      // Verify delete actually works after repair
      seedTestData(TEST_SESSION_2);
      const result = messageIndexDb.deleteSessionIndex(TEST_SESSION_2);
      expect(result).toBe(true);

      const remaining = db
        .prepare('SELECT * FROM message_index WHERE session_id = ?')
        .all(TEST_SESSION_2);
      expect(remaining).toHaveLength(0);
    });

    it('should not modify triggers that already use direct DELETE', () => {
      // Ensure the good trigger is in place
      ensureGoodTrigger();

      const beforeSql = (
        db
          .prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='message_index_ad'")
          .get() as { sql: string }
      ).sql;

      // Run the repair check — should be a no-op
      const adTrigger = db
        .prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='message_index_ad'")
        .get() as { sql: string } | undefined;
      const shouldFix = adTrigger?.sql && adTrigger.sql.includes("'delete'");
      expect(shouldFix).toBeFalsy();

      // Verify trigger unchanged
      const afterSql = (
        db
          .prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='message_index_ad'")
          .get() as { sql: string }
      ).sql;
      expect(afterSql).toBe(beforeSql);
    });
  });

  describe('FTS entries stay consistent through insert-delete cycles', () => {
    it('should correctly maintain FTS index through multiple insert/delete cycles', () => {
      // Cycle 1: Insert
      seedTestData(TEST_SESSION);
      const fts1 = db
        .prepare('SELECT count(*) as cnt FROM messages_fts WHERE session_id = ?')
        .get(TEST_SESSION) as { cnt: number };
      expect(fts1.cnt).toBe(2);

      // Cycle 1: Delete
      messageIndexDb.deleteSessionIndex(TEST_SESSION);
      const fts2 = db
        .prepare('SELECT count(*) as cnt FROM messages_fts WHERE session_id = ?')
        .get(TEST_SESSION) as { cnt: number };
      expect(fts2.cnt).toBe(0);

      // Cycle 2: Re-insert
      seedTestData(TEST_SESSION);
      const fts3 = db
        .prepare('SELECT count(*) as cnt FROM messages_fts WHERE session_id = ?')
        .get(TEST_SESSION) as { cnt: number };
      expect(fts3.cnt).toBe(2);

      // Cycle 2: Delete again
      messageIndexDb.deleteSessionIndex(TEST_SESSION);
      const fts4 = db
        .prepare('SELECT count(*) as cnt FROM messages_fts WHERE session_id = ?')
        .get(TEST_SESSION) as { cnt: number };
      expect(fts4.cnt).toBe(0);
    });
  });
});
