// S3 Event Bus — subscribe tests (Task 1.5).
//
// Scopes all inserts to a per-file session_id/project_path so jest parallel
// workers do not stomp each other. Every subscribe() call filters by the
// same session_id so live tests only see this test file's events.

import { db } from '@server/database/connection';
import { emitEvent } from '@server/services/event-bus/emit';
import { subscribe } from '@server/services/event-bus/subscribe';

import type { EventRow } from '@server/services/event-bus/types';

const TEST_SESSION = 'test-event-bus-subscribe';
const TEST_PROJECT = '/tmp/test-event-bus-subscribe';

function deleteTestRows(): void {
  db.prepare('DELETE FROM events WHERE session_id = ? OR project_path = ?').run(
    TEST_SESSION,
    TEST_PROJECT
  );
}

function emit(extras: { event_type: string; source?: EventRow['source']; payload?: unknown }) {
  return emitEvent({
    source: extras.source ?? 'tasks',
    event_type: extras.event_type,
    session_id: TEST_SESSION,
    project_path: TEST_PROJECT,
    payload: extras.payload,
  });
}

describe('subscribe', () => {
  beforeEach(() => {
    deleteTestRows();
  });

  afterAll(() => {
    deleteTestRows();
  });

  it('backfills events with id > since in monotonic order', async () => {
    const a = emit({ event_type: 'a' });
    const b = emit({ event_type: 'b' });
    const c = emit({ event_type: 'c' });

    const seen: EventRow[] = [];
    const sub = subscribe({ since: a.id, sessionId: TEST_SESSION }, (row) => {
      seen.push(row);
    });

    // Backfill is synchronous in the current implementation but allow a
    // microtask drain for safety.
    await Promise.resolve();

    expect(seen.map((r) => r.id)).toEqual([b.id, c.id]);
    expect(sub.cursor).toBe(c.id);
    sub.unsubscribe();
  });

  it('backfills from 0 when since is 0', async () => {
    const a = emit({ event_type: 'a' });
    const b = emit({ event_type: 'b' });

    const seen: EventRow[] = [];
    const sub = subscribe({ since: 0, sessionId: TEST_SESSION }, (row) => {
      seen.push(row);
    });
    await Promise.resolve();

    expect(seen.map((r) => r.id)).toEqual([a.id, b.id]);
    expect(sub.cursor).toBe(b.id);
    sub.unsubscribe();
  });

  it('omitting since skips backfill and only delivers live events', async () => {
    emit({ event_type: 'pre-1' });
    emit({ event_type: 'pre-2' });

    const seen: EventRow[] = [];
    const sub = subscribe({ sessionId: TEST_SESSION }, (row) => {
      seen.push(row);
    });
    await Promise.resolve();
    expect(seen).toHaveLength(0);

    const after = emit({ event_type: 'after' });
    expect(seen.map((r) => r.id)).toEqual([after.id]);
    expect(sub.cursor).toBe(after.id);
    sub.unsubscribe();
  });

  it('delivers backfill and then live events (cursor advances atomically)', async () => {
    const a = emit({ event_type: 'a' });
    const b = emit({ event_type: 'b' });

    const seen: EventRow[] = [];
    const sub = subscribe({ since: 0, sessionId: TEST_SESSION }, (row) => {
      seen.push(row);
    });
    await Promise.resolve();
    expect(seen.map((r) => r.id)).toEqual([a.id, b.id]);

    const c = emit({ event_type: 'c' });
    expect(seen.map((r) => r.id)).toEqual([a.id, b.id, c.id]);
    expect(sub.cursor).toBe(c.id);
    sub.unsubscribe();
  });

  it('filters by sources allow-list', async () => {
    emit({ source: 'tasks', event_type: 't' });
    emit({ source: 'session', event_type: 's' });
    const schedRow = emit({ source: 'scheduler', event_type: 'sch' });

    const seen: EventRow[] = [];
    const sub = subscribe({ sources: ['scheduler'], since: 0, sessionId: TEST_SESSION }, (row) => {
      seen.push(row);
    });
    await Promise.resolve();

    expect(seen.map((r) => r.id)).toEqual([schedRow.id]);
    sub.unsubscribe();
  });

  it('filters by sessionId (rejects other sessions)', async () => {
    emit({ event_type: 'mine' });
    emitEvent({
      source: 'tasks',
      event_type: 'theirs',
      session_id: 'someone-else',
      project_path: TEST_PROJECT,
    });

    const seen: EventRow[] = [];
    const sub = subscribe({ since: 0, sessionId: TEST_SESSION }, (row) => {
      seen.push(row);
    });
    await Promise.resolve();

    expect(seen.every((r) => r.session_id === TEST_SESSION)).toBe(true);
    expect(seen.some((r) => r.event_type === 'mine')).toBe(true);
    expect(seen.some((r) => r.event_type === 'theirs')).toBe(false);
    sub.unsubscribe();
  });

  it('filters by projectPath (rejects other projects)', async () => {
    emit({ event_type: 'mine' });
    emitEvent({
      source: 'tasks',
      event_type: 'theirs',
      session_id: TEST_SESSION,
      project_path: '/tmp/other-project',
    });

    const seen: EventRow[] = [];
    const sub = subscribe({ since: 0, projectPath: TEST_PROJECT }, (row) => {
      seen.push(row);
    });
    await Promise.resolve();

    expect(seen.every((r) => r.project_path === TEST_PROJECT)).toBe(true);
    expect(seen.some((r) => r.event_type === 'mine')).toBe(true);
    expect(seen.some((r) => r.event_type === 'theirs')).toBe(false);
    sub.unsubscribe();
  });

  it('unsubscribe stops live delivery', async () => {
    const seen: EventRow[] = [];
    const sub = subscribe({ sessionId: TEST_SESSION }, (row) => {
      seen.push(row);
    });
    emit({ event_type: 'before' });
    expect(seen).toHaveLength(1);

    sub.unsubscribe();
    emit({ event_type: 'after' });
    expect(seen).toHaveLength(1);
  });

  it('AbortSignal triggers unsubscribe', async () => {
    const controller = new AbortController();
    const seen: EventRow[] = [];
    subscribe({ sessionId: TEST_SESSION, signal: controller.signal }, (row) => {
      seen.push(row);
    });
    emit({ event_type: 'before-abort' });
    expect(seen).toHaveLength(1);

    controller.abort();
    emit({ event_type: 'after-abort' });
    expect(seen).toHaveLength(1);
  });

  it('subscribe is a no-op when signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const seen: EventRow[] = [];
    const sub = subscribe({ sessionId: TEST_SESSION, signal: controller.signal }, (row) => {
      seen.push(row);
    });
    emit({ event_type: 'x' });
    expect(seen).toHaveLength(0);
    sub.unsubscribe();
  });

  it('callback throw does not break delivery to other subscribers', async () => {
    const seenA: EventRow[] = [];
    const seenB: EventRow[] = [];
    const subA = subscribe({ sessionId: TEST_SESSION }, () => {
      throw new Error('boom');
    });
    const subB = subscribe({ sessionId: TEST_SESSION }, (row) => {
      seenB.push(row);
    });
    const row = emit({ event_type: 'x' });
    expect(seenA).toHaveLength(0);
    expect(seenB.map((r) => r.id)).toEqual([row.id]);
    subA.unsubscribe();
    subB.unsubscribe();
  });
});
