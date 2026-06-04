/**
 * S0 regression: TodoWrite persistence via the message-loop interception.
 *
 * Guards the live write path (server/claude-sdk/message-loop.ts ->
 * server/services/todo-write-recorder.ts -> server/database/session-tasks.ts).
 * Three scenarios are locked in by the S0 architecture decision (R-1):
 *
 *   1. Happy path  — a complete TodoWrite frame writes one row per todo
 *      with the right status / ordering / source / project_path.
 *   2. Error isolation — if the DAO upsertFrame throws, the recorder
 *      swallows the exception so the message-loop is not aborted.
 *   3. Idempotency — replaying the same frame_id leaves DB state unchanged
 *      (no duplicate rows, no created_at flapping).
 *
 * The plan originally drafted the test against vitest with __setDbForTests +
 * runMigrations(db); we instead use the same jest pattern as the rest of the
 * regression suite — the test server's better-sqlite3 file via the state
 * file. R-1 chose to keep the DAO using the shared connection (no DI), so
 * this is the only viable injection point and matches the production path
 * exactly.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

const { recordTodoWriteIfPresent } = await import('@server/services/todo-write-recorder');
const { sessionTasksDb } = await import('@server/database/session-tasks');
const { db } = await import('@server/database/connection');

const SESSION_ID = 'sess-s0-regression';
const PROJECT_PATH = '/tmp/ccui-s0-regression';

function makeTodoWriteFrame(
  blockId: string,
  todos: Array<{ content: string; status: string; activeForm?: string }>
) {
  return {
    type: 'assistant',
    message: {
      content: [{ type: 'tool_use', id: blockId, name: 'TodoWrite', input: { todos } }],
    },
  };
}

describe('S0 regression: TodoWrite via message-loop interception', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM session_tasks WHERE session_id = ?').run(SESSION_ID);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('happy path: complete TodoWrite frame produces session_tasks rows', () => {
    const frame = makeTodoWriteFrame('tu_001', [
      { content: 'Write spec', status: 'completed', activeForm: 'Writing spec' },
      { content: 'Write plan', status: 'in_progress', activeForm: 'Writing plan' },
      { content: 'Ship S0', status: 'pending', activeForm: 'Shipping S0' },
    ]);

    recordTodoWriteIfPresent(frame, SESSION_ID, PROJECT_PATH);

    const rows = sessionTasksDb.listBySession(SESSION_ID);
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.status)).toEqual(['completed', 'in_progress', 'pending']);
    expect(rows.map((r) => r.ordinal)).toEqual([0, 1, 2]);
    expect(rows.every((r) => r.source === 'todowrite')).toBe(true);
    expect(rows.every((r) => r.project_path === PROJECT_PATH)).toBe(true);
  });

  it('error isolation: DAO throw does not abort recordTodoWriteIfPresent', () => {
    const spy = jest.spyOn(sessionTasksDb, 'upsertFrame').mockImplementation(() => {
      throw new Error('simulated DAO failure');
    });

    const frame = makeTodoWriteFrame('tu_err', [
      { content: 'Boom', status: 'pending', activeForm: 'Booming' },
    ]);

    // Must NOT throw — message-loop must be allowed to continue.
    expect(() => recordTodoWriteIfPresent(frame, SESSION_ID, PROJECT_PATH)).not.toThrow();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('idempotency: replaying the same frame_id leaves DB unchanged', () => {
    const frame = makeTodoWriteFrame('tu_idem', [
      { content: 'A', status: 'pending', activeForm: 'Doing A' },
      { content: 'B', status: 'in_progress', activeForm: 'Doing B' },
    ]);

    recordTodoWriteIfPresent(frame, SESSION_ID, PROJECT_PATH);
    const firstSnapshot = sessionTasksDb.listBySession(SESSION_ID).map((r) => ({
      id: r.id,
      status: r.status,
      ordinal: r.ordinal,
      created_at: r.created_at,
    }));

    recordTodoWriteIfPresent(frame, SESSION_ID, PROJECT_PATH); // replay

    const secondSnapshot = sessionTasksDb.listBySession(SESSION_ID).map((r) => ({
      id: r.id,
      status: r.status,
      ordinal: r.ordinal,
      created_at: r.created_at,
    }));

    expect(secondSnapshot).toEqual(firstSnapshot);
    // No duplicates introduced.
    expect(secondSnapshot).toHaveLength(2);
  });
});
