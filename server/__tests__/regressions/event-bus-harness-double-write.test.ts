// S3 Event Bus regression — Task 2.1.
//
// Asserts that calling harnessDb.createEvent(...) double-writes a row into
// the `events` table with source='harness', mirroring the harness_events row.
//
// All test rows are scoped by per-file feature_list_id / session_id so
// parallel jest workers against the shared SQLite do not race.

import { db } from '@server/database/connection';
import { harnessDb } from '@server/harness/database/harness-db';

const TEST_FL_ID = `evbus-h-fl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const TEST_SESSION_ID = `evbus-h-sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function cleanup(): void {
  db.prepare('DELETE FROM events WHERE session_id = ? OR source_pk = ?').run(
    TEST_SESSION_ID,
    TEST_FL_ID
  );
  db.prepare('DELETE FROM harness_events WHERE feature_list_id = ?').run(TEST_FL_ID);
  db.prepare('DELETE FROM feature_lists WHERE id = ?').run(TEST_FL_ID);
}

describe('regression: harness.createEvent → events double-write', () => {
  beforeAll(() => {
    cleanup();
    // FK constraint: harness_events.feature_list_id REFERENCES feature_lists(id).
    db.prepare(
      "INSERT INTO feature_lists (id, session_id, project_path, name) VALUES (?, ?, '/tmp/evbus-h', '')"
    ).run(TEST_FL_ID, TEST_SESSION_ID);
  });

  afterAll(() => {
    cleanup();
  });

  beforeEach(() => {
    db.prepare('DELETE FROM events WHERE source = ? AND source_pk = ?').run('harness', TEST_FL_ID);
  });

  it('inserts a corresponding row into events when createEvent is called', () => {
    harnessDb.createEvent({
      featureListId: TEST_FL_ID,
      eventType: 'feature_list_created',
      sessionId: TEST_SESSION_ID,
      payload: { foo: 1 },
    });

    const rows = db
      .prepare(
        "SELECT event_type, session_id, payload FROM events WHERE source = 'harness' AND source_pk = ?"
      )
      .all(TEST_FL_ID) as Array<{ event_type: string; session_id: string | null; payload: string }>;

    expect(rows).toHaveLength(1);
    expect(rows[0].event_type).toBe('feature_list_created');
    expect(rows[0].session_id).toBe(TEST_SESSION_ID);
    expect(JSON.parse(rows[0].payload)).toEqual({ foo: 1 });
  });

  it('reuses the harness event_type verbatim in the events row', () => {
    harnessDb.createEvent({
      featureListId: TEST_FL_ID,
      eventType: 'iteration_requested',
      sessionId: TEST_SESSION_ID,
      payload: null,
    });

    const row = db
      .prepare(
        "SELECT event_type FROM events WHERE source = 'harness' AND source_pk = ? ORDER BY id DESC LIMIT 1"
      )
      .get(TEST_FL_ID) as { event_type: string };
    expect(row.event_type).toBe('iteration_requested');
  });

  it('handles null payload without crashing', () => {
    expect(() =>
      harnessDb.createEvent({
        featureListId: TEST_FL_ID,
        eventType: 'planner_started',
        sessionId: TEST_SESSION_ID,
      })
    ).not.toThrow();

    const row = db
      .prepare(
        "SELECT payload FROM events WHERE source = 'harness' AND source_pk = ? ORDER BY id DESC LIMIT 1"
      )
      .get(TEST_FL_ID) as { payload: string | null };
    expect(row.payload).toBeNull();
  });
});
