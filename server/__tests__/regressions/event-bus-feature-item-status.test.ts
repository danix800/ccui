// S3 Event Bus regression — Task 2.6.
//
// Asserts that harnessDb.updateFeature emits feature_status_changed
// only when the `status` column actually flips (same-status updates
// are silent on the bus even though the UPDATE still touches updated_at).

import { db } from '@server/database/connection';
import { harnessDb } from '@server/harness/database/harness-db';

const TEST_FL_ID = `evbus-fi-fl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const TEST_SESSION_ID = `evbus-fi-sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const TEST_PROJECT_PATH = `/tmp/evbus-fi-${Math.random().toString(36).slice(2, 8)}`;
const TEST_ITEM_ID = `evbus-fi-item-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

interface EventsRow {
  event_type: string;
  source: string;
  source_pk: string | null;
  payload: string | null;
}

function rowsForItem(): EventsRow[] {
  return db
    .prepare(
      "SELECT event_type, source, source_pk, payload FROM events WHERE source = 'feature_item' AND source_pk = ? ORDER BY id ASC"
    )
    .all(TEST_ITEM_ID) as EventsRow[];
}

function cleanup(): void {
  db.prepare('DELETE FROM events WHERE source_pk = ?').run(TEST_ITEM_ID);
  db.prepare('DELETE FROM feature_items WHERE id = ?').run(TEST_ITEM_ID);
  db.prepare('DELETE FROM feature_lists WHERE id = ?').run(TEST_FL_ID);
}

describe('regression: harness.updateFeature → feature_item events', () => {
  beforeAll(() => {
    cleanup();
    db.prepare(
      "INSERT INTO feature_lists (id, session_id, project_path, name) VALUES (?, ?, ?, '')"
    ).run(TEST_FL_ID, TEST_SESSION_ID, TEST_PROJECT_PATH);
    db.prepare(
      `INSERT INTO feature_items (id, feature_list_id, seq, name, status) VALUES (?, ?, ?, ?, 'pending')`
    ).run(TEST_ITEM_ID, TEST_FL_ID, 1, 'Test Item');
  });

  afterAll(cleanup);

  beforeEach(() => {
    db.prepare('DELETE FROM events WHERE source_pk = ?').run(TEST_ITEM_ID);
    db.prepare("UPDATE feature_items SET status = 'pending' WHERE id = ?").run(TEST_ITEM_ID);
  });

  it('emits feature_status_changed when status actually flips', () => {
    const res = harnessDb.updateFeature(TEST_ITEM_ID, { status: 'in_progress' });
    expect(res.updated).toBe(true);

    const r = rowsForItem();
    expect(r).toHaveLength(1);
    expect(r[0].event_type).toBe('feature_status_changed');
    expect(r[0].source_pk).toBe(TEST_ITEM_ID);
    const payload = JSON.parse(r[0].payload ?? '{}') as Record<string, unknown>;
    expect(payload.feature_id).toBe(TEST_ITEM_ID);
    expect(payload.feature_list_id).toBe(TEST_FL_ID);
    expect(payload.from_status).toBe('pending');
    expect(payload.to_status).toBe('in_progress');
  });

  it('emits nothing when status is the same as before', () => {
    // Row is already 'pending'; setting it to 'pending' again must not emit.
    const res = harnessDb.updateFeature(TEST_ITEM_ID, { status: 'pending' });
    expect(res.updated).toBe(true); // UPDATE still touches updated_at → changes=1
    expect(rowsForItem()).toHaveLength(0);
  });

  it('captures from_status from the prior row (pending → completed)', () => {
    const res = harnessDb.updateFeature(TEST_ITEM_ID, { status: 'completed' });
    expect(res.updated).toBe(true);
    const r = rowsForItem();
    expect(r).toHaveLength(1);
    const payload = JSON.parse(r[0].payload ?? '{}') as Record<string, unknown>;
    expect(payload.from_status).toBe('pending');
    expect(payload.to_status).toBe('completed');
  });

  it('emits nothing when no row matches (already deleted)', () => {
    const res = harnessDb.updateFeature('missing-id', { status: 'completed' });
    expect(res.updated).toBe(false);
    expect(
      db
        .prepare(
          "SELECT COUNT(*) as c FROM events WHERE source = 'feature_item' AND source_pk = 'missing-id'"
        )
        .get() as { c: number }
    ).toEqual({ c: 0 });
  });
});
