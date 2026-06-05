// server/__tests__/regressions/inbox-snapshot-builder.test.ts
//
// vc-02, vc-03, vc-04 — snapshot builder for the active tab.

import { beforeEach, describe, expect, it } from '@jest/globals';
import Database from 'better-sqlite3';

import {
  __test_setDbForSnapshot,
  buildInboxSnapshotForUser,
} from '@server/services/inbox/snapshot';

let db: Database.Database;

function seedSchema(d: Database.Database): void {
  d.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, inbox_last_visited_at INTEGER);
    CREATE TABLE app_sessions (app_session_id TEXT PRIMARY KEY);
    CREATE TABLE master_messages (
      id INTEGER PRIMARY KEY,
      from_session_id TEXT,
      from_project_path TEXT,
      type TEXT,
      priority TEXT,
      summary TEXT,
      details TEXT,
      suggested_target TEXT,
      status TEXT,
      handled_by TEXT,
      handled_at DATETIME,
      response TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  d.prepare(`INSERT INTO users (id, username) VALUES (1, 'alice')`).run();
  d.prepare(`INSERT INTO app_sessions (app_session_id) VALUES ('app-existing')`).run();
}

function insertMm(
  d: Database.Database,
  partial: {
    type: string;
    status: string;
    severity?: string;
    priority?: string;
    target?: string;
    createdAt?: string;
  }
): number {
  const details = JSON.stringify({
    source: 'conductor',
    source_signal_id: 4711,
    source_signal_hash: 'hash',
    batch_size: 2,
    triaged_at: '2026-06-05T07:21:09.000Z',
    severity: partial.severity ?? 'normal',
    recommended_action: 'investigate',
    target_session_id: partial.target ?? 'app-existing',
    rationale: 'A rather long rationale that talks about what happened.',
    next_steps: [{ step: 'do thing', owner: 'agent', urgency: 'now' }],
  });
  const stmt = d.prepare(`INSERT INTO master_messages
    (from_session_id, from_project_path, type, priority, summary, details,
     suggested_target, status, created_at)
    VALUES ('__conductor__', '/p', ?, ?, 'A rather long rationale that talks…',
            ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`);
  const createdAtParam: string | null = partial.createdAt ?? null;
  const res = stmt.run(
    partial.type,
    partial.priority ?? 'normal',
    details,
    partial.target ?? 'app-existing',
    partial.status,
    createdAtParam
  );
  return Number(res.lastInsertRowid);
}

beforeEach(() => {
  db = new Database(':memory:');
  seedSchema(db);
  __test_setDbForSnapshot(db);
});

describe('regression: snapshot builder', () => {
  it('vc-02: filters to triage:* + status pending|processing', () => {
    insertMm(db, { type: 'triage:investigate', status: 'pending' });
    insertMm(db, { type: 'triage:wait', status: 'handled' });
    insertMm(db, { type: 'stuck_signal:idle', status: 'pending' });
    const snap = buildInboxSnapshotForUser(1);
    expect(snap.items).toHaveLength(1);
    expect(snap.items[0]?.type).toBe('triage:investigate');
  });

  it('vc-03: is_unread is true when inbox_last_visited_at is NULL', () => {
    insertMm(db, { type: 'triage:investigate', status: 'pending' });
    const snap = buildInboxSnapshotForUser(1);
    expect(snap.items[0]?.is_unread).toBe(true);
  });

  it('vc-03: is_unread is false for rows older than inbox_last_visited_at', () => {
    insertMm(db, {
      type: 'triage:investigate',
      status: 'pending',
      createdAt: '2020-01-01 00:00:00',
    });
    // Set last_visited to now (long after 2020).
    db.prepare(`UPDATE users SET inbox_last_visited_at = ? WHERE id = 1`).run(Date.now());
    const snap = buildInboxSnapshotForUser(1);
    expect(snap.items[0]?.is_unread).toBe(false);
  });

  it('vc-04: unread_count equals items.filter(i => i.is_unread).length', () => {
    insertMm(db, {
      type: 'triage:investigate',
      status: 'pending',
      createdAt: '2020-01-01 00:00:00',
    });
    insertMm(db, { type: 'triage:wait', status: 'processing' }); // now
    db.prepare(`UPDATE users SET inbox_last_visited_at = ? WHERE id = 1`).run(
      Date.parse('2021-01-01T00:00:00Z')
    );
    const snap = buildInboxSnapshotForUser(1);
    expect(snap.items.length).toBe(2);
    expect(snap.unread_count).toBe(snap.items.filter((i) => i.is_unread).length);
  });

  it('target_session_exists is false when app_session_id is gone', () => {
    insertMm(db, { type: 'triage:investigate', status: 'pending', target: 'app-gone' });
    const snap = buildInboxSnapshotForUser(1);
    expect(snap.items[0]?.target_session_exists).toBe(false);
  });

  it('severity_effective maps normal → medium (spec §3.1)', () => {
    insertMm(db, {
      type: 'triage:wait',
      status: 'pending',
      severity: 'normal',
      priority: 'normal',
    });
    const snap = buildInboxSnapshotForUser(1);
    expect(snap.items[0]?.severity_effective).toBe('medium');
  });
});
