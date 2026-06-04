/**
 * Regression: Unified Task Layer S0 — session_tasks repository upsert.
 *
 * sessionTasksDb.upsertFrame() persists a TodoWrite snapshot using a stable
 * id keyed on (session_id, ordinal, content) and replace-semantics within a
 * session: items missing from a later frame are removed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, it, expect, beforeEach } from '@jest/globals';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

const { sessionTasksDb } = await import('@server/database/session-tasks');
const { db } = await import('@server/database/connection');

describe('session_tasks upsert (S0)', () => {
  const SESSION = 'test-session-s0-upsert';
  beforeEach(() => {
    db.prepare('DELETE FROM session_tasks WHERE session_id = ?').run(SESSION);
  });

  it('inserts one row per item on first frame', () => {
    sessionTasksDb.upsertFrame({
      session_id: SESSION,
      project_path: '/x',
      frame_id: 'frame-1',
      items: [
        { ordinal: 0, content: 'Do A', active_form: 'Doing A', status: 'pending' },
        { ordinal: 1, content: 'Do B', active_form: 'Doing B', status: 'pending' },
      ],
    });
    const rows = sessionTasksDb.listBySession(SESSION);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.content).sort()).toEqual(['Do A', 'Do B']);
  });

  it('updates same row when same item re-frames with new status (stable id)', () => {
    sessionTasksDb.upsertFrame({
      session_id: SESSION,
      project_path: '/x',
      frame_id: 'frame-1',
      items: [{ ordinal: 0, content: 'Do A', status: 'pending' }],
    });
    const idBefore = sessionTasksDb.listBySession(SESSION)[0].id;
    sessionTasksDb.upsertFrame({
      session_id: SESSION,
      project_path: '/x',
      frame_id: 'frame-2',
      items: [{ ordinal: 0, content: 'Do A', status: 'completed' }],
    });
    const after = sessionTasksDb.listBySession(SESSION);
    expect(after).toHaveLength(1);
    expect(after[0].id).toBe(idBefore);
    expect(after[0].status).toBe('completed');
    expect(after[0].completed_at).not.toBeNull();
  });

  it('removes tasks that disappeared from a later frame (replace semantics)', () => {
    sessionTasksDb.upsertFrame({
      session_id: SESSION,
      project_path: '/x',
      frame_id: 'f1',
      items: [
        { ordinal: 0, content: 'A', status: 'pending' },
        { ordinal: 1, content: 'B', status: 'pending' },
      ],
    });
    sessionTasksDb.upsertFrame({
      session_id: SESSION,
      project_path: '/x',
      frame_id: 'f2',
      items: [{ ordinal: 0, content: 'A', status: 'completed' }],
    });
    const after = sessionTasksDb.listBySession(SESSION);
    expect(after).toHaveLength(1);
    expect(after[0].content).toBe('A');
  });
});
