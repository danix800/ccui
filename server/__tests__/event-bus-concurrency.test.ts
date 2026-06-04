// S3 Event Bus — high-throughput delivery test (Task 1.6).
//
// JS is single-threaded and better-sqlite3 is synchronous, so true
// "concurrent" emits inside a single test process are indistinguishable
// from a tight sequential loop — this test verifies that 100 back-to-back
// emits all land on a single subscriber in monotonic id order with no
// drops.

import { db } from '@server/database/connection';
import { emitEvent, subscribe } from '@server/services/event-bus';

import type { EventRow } from '@server/services/event-bus';

const TEST_SESSION = 'test-event-bus-concurrency';
const TEST_PROJECT = '/tmp/test-event-bus-concurrency';

function deleteTestRows(): void {
  db.prepare('DELETE FROM events WHERE session_id = ? OR project_path = ?').run(
    TEST_SESSION,
    TEST_PROJECT
  );
}

describe('event-bus high-throughput delivery', () => {
  beforeEach(() => {
    deleteTestRows();
  });

  afterAll(() => {
    deleteTestRows();
  });

  it('delivers 100 emits to a single subscriber in monotonic id order', () => {
    const seen: EventRow[] = [];
    const sub = subscribe({ sessionId: TEST_SESSION }, (row) => {
      seen.push(row);
    });

    const emitted: EventRow[] = [];
    for (let i = 0; i < 100; i++) {
      emitted.push(
        emitEvent({
          source: 'tasks',
          event_type: 'bulk',
          session_id: TEST_SESSION,
          project_path: TEST_PROJECT,
          payload: { i },
        })
      );
    }

    expect(seen).toHaveLength(100);
    const seenIds = seen.map((r) => r.id);
    const emittedIds = emitted.map((r) => r.id);
    expect(seenIds).toEqual(emittedIds);
    // Strictly increasing
    for (let i = 1; i < seenIds.length; i++) {
      expect(seenIds[i]).toBeGreaterThan(seenIds[i - 1]);
    }
    expect(sub.cursor).toBe(emittedIds[emittedIds.length - 1]);
    sub.unsubscribe();
  });
});
