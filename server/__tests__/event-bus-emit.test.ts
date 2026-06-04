// S3 Event Bus — emitEvent tests (Task 1.4).
//
// Scopes all inserts to a per-file session_id/project_path to remain safe
// when jest runs test files in parallel workers against the same DB.

import { db } from '@server/database/connection';
import { bus } from '@server/services/event-bus/bus';
import { emitEvent } from '@server/services/event-bus/emit';

import type { EventRow } from '@server/services/event-bus/types';

const TEST_SESSION = 'test-event-bus-emit';
const TEST_PROJECT = '/tmp/test-event-bus-emit';

function deleteTestRows(): void {
  db.prepare('DELETE FROM events WHERE session_id = ? OR project_path = ?').run(
    TEST_SESSION,
    TEST_PROJECT
  );
}

describe('emitEvent', () => {
  beforeEach(() => {
    deleteTestRows();
  });

  afterAll(() => {
    deleteTestRows();
  });

  it('inserts a row and returns it with id, source, payload, created_at', () => {
    const row = emitEvent({
      source: 'tasks',
      event_type: 'task.updated',
      session_id: TEST_SESSION,
      project_path: TEST_PROJECT,
      source_pk: 'task-1',
      payload: { status: 'completed' },
    });

    expect(row.id).toBeGreaterThan(0);
    expect(row.source).toBe('tasks');
    expect(row.event_type).toBe('task.updated');
    expect(row.session_id).toBe(TEST_SESSION);
    expect(row.project_path).toBe(TEST_PROJECT);
    expect(row.source_pk).toBe('task-1');
    expect(row.payload).toEqual({ status: 'completed' });
    expect(typeof row.created_at).toBe('number');

    const persisted = db.prepare('SELECT * FROM events WHERE id = ?').get(row.id) as {
      payload: string;
      source: string;
      event_type: string;
    };
    expect(persisted.source).toBe('tasks');
    expect(persisted.event_type).toBe('task.updated');
    expect(JSON.parse(persisted.payload)).toEqual({ status: 'completed' });
  });

  it('rejects invalid source via CHECK constraint', () => {
    expect(() =>
      emitEvent({
        // @ts-expect-error invalid source for negative test
        source: 'bogus',
        event_type: 'x',
        session_id: TEST_SESSION,
        project_path: TEST_PROJECT,
      })
    ).toThrow(/CHECK/i);
  });

  it('serializes object payloads to JSON', () => {
    const row = emitEvent({
      source: 'session',
      event_type: 'session.created',
      session_id: TEST_SESSION,
      project_path: TEST_PROJECT,
      payload: { foo: 'bar', n: 42, deep: { ok: true } },
    });
    const persisted = db.prepare('SELECT payload FROM events WHERE id = ?').get(row.id) as {
      payload: string;
    };
    expect(JSON.parse(persisted.payload)).toEqual({ foo: 'bar', n: 42, deep: { ok: true } });
    expect(row.payload).toEqual({ foo: 'bar', n: 42, deep: { ok: true } });
  });

  it('omits payload to NULL when not provided', () => {
    const row = emitEvent({
      source: 'session',
      event_type: 'session.aborted',
      session_id: TEST_SESSION,
      project_path: TEST_PROJECT,
    });
    const persisted = db.prepare('SELECT payload FROM events WHERE id = ?').get(row.id) as {
      payload: string | null;
    };
    expect(persisted.payload).toBeNull();
    expect(row.payload).toBeUndefined();
  });

  it('synchronously fires bus listeners with the inserted row', () => {
    const seen: EventRow[] = [];
    const listener = (row: EventRow): void => {
      seen.push(row);
    };
    bus.on('event', listener);
    try {
      const row = emitEvent({
        source: 'tasks',
        event_type: 'task.created',
        session_id: TEST_SESSION,
        project_path: TEST_PROJECT,
        payload: { id: 'task-2' },
      });
      // Filter to events we just emitted (other parallel tests in the same
      // worker may have emitted unrelated events).
      const ours = seen.filter((r) => r.id === row.id);
      expect(ours).toHaveLength(1);
      expect(ours[0]).toEqual(row);
    } finally {
      bus.off('event', listener);
    }
  });

  it('isolates subscriber errors — other listeners still fire', () => {
    const seen: number[] = [];
    const bad = (): void => {
      throw new Error('boom');
    };
    const good = (row: EventRow): void => {
      seen.push(row.id);
    };
    bus.on('event', bad);
    bus.on('event', good);
    try {
      const row = emitEvent({
        source: 'tasks',
        event_type: 'task.errored',
        session_id: TEST_SESSION,
        project_path: TEST_PROJECT,
      });
      expect(seen).toContain(row.id);
    } finally {
      bus.off('event', bad);
      bus.off('event', good);
    }
  });
});
