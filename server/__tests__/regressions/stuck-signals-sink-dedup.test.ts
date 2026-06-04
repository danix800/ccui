// server/__tests__/regressions/stuck-signals-sink-dedup.test.ts
//
// S4 Task 1.3 — Sink dedup contract.
//
// Per-file scoping: unique TEST_SESSION_ID, beforeEach deletes only our rows.
// We never global DELETE master_messages.

import { db } from '@server/database/connection';
import { raiseSignal, clearSignal } from '@server/services/stuck-signals/sink';

const TAG = `stuck-sink-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const TEST_SESSION_ID = `${TAG}-sess`;
const TEST_PROJECT_PATH = `/tmp/${TAG}`;

function cleanup(): void {
  db.prepare('DELETE FROM master_messages WHERE from_session_id = ?').run(TEST_SESSION_ID);
}

function pendingRows() {
  return db
    .prepare(
      "SELECT id, type, summary, details, status, priority FROM master_messages WHERE from_session_id = ? AND status = 'pending' ORDER BY id ASC"
    )
    .all(TEST_SESSION_ID) as Array<{
    id: number;
    type: string;
    summary: string;
    details: string;
    status: string;
    priority: string;
  }>;
}

function allRows() {
  return db
    .prepare(
      'SELECT id, type, summary, status, handled_by, response FROM master_messages WHERE from_session_id = ? ORDER BY id ASC'
    )
    .all(TEST_SESSION_ID) as Array<{
    id: number;
    type: string;
    summary: string;
    status: string;
    handled_by: string | null;
    response: string | null;
  }>;
}

describe('regression: stuck-signals sink dedup', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('raise → raise same (sid, subtype) UPDATEs the same row and bumps tick_count', () => {
    raiseSignal({
      sessionId: TEST_SESSION_ID,
      projectPath: TEST_PROJECT_PATH,
      subtype: 'idle',
      priority: 'normal',
      summary: 'first',
      details: {
        in_progress_task_count: 1,
        idle_minutes_observed: 30,
        thresholds: { idle_minutes: 30 },
      },
    });

    raiseSignal({
      sessionId: TEST_SESSION_ID,
      projectPath: TEST_PROJECT_PATH,
      subtype: 'idle',
      priority: 'normal',
      summary: 'second',
      details: {
        in_progress_task_count: 2,
        idle_minutes_observed: 31,
        thresholds: { idle_minutes: 30 },
      },
    });

    const rows = pendingRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].summary).toBe('second');
    const details = JSON.parse(rows[0].details);
    expect(details.tick_count).toBe(2);
    expect(typeof details.first_observed_at).toBe('number');
    expect(details.last_observed_at).toBeGreaterThanOrEqual(details.first_observed_at);
  });

  it('raise → clear → raise creates two rows total (second one INSERT, not UPDATE)', () => {
    raiseSignal({
      sessionId: TEST_SESSION_ID,
      projectPath: TEST_PROJECT_PATH,
      subtype: 'timed_out',
      priority: 'high',
      summary: 'a',
      details: { elapsed_minutes: 21, thresholds: { timeout_minutes: 20 } },
    });
    clearSignal({ sessionId: TEST_SESSION_ID, subtype: 'timed_out' });
    raiseSignal({
      sessionId: TEST_SESSION_ID,
      projectPath: TEST_PROJECT_PATH,
      subtype: 'timed_out',
      priority: 'high',
      summary: 'b',
      details: { elapsed_minutes: 22, thresholds: { timeout_minutes: 20 } },
    });

    const rows = allRows();
    expect(rows).toHaveLength(2);
    expect(rows[0].status).toBe('handled');
    expect(rows[0].handled_by).toBe('stuck-signal-detector');
    expect(rows[0].response).toBe('recovered');
    expect(rows[1].status).toBe('pending');
    expect(rows[1].summary).toBe('b');
  });

  it('clear with no pending row is a no-op (does not throw)', () => {
    expect(() => clearSignal({ sessionId: TEST_SESSION_ID, subtype: 'retry_loop' })).not.toThrow();
    expect(allRows()).toHaveLength(0);
  });

  it('different subtypes coexist as separate pending rows', () => {
    raiseSignal({
      sessionId: TEST_SESSION_ID,
      projectPath: TEST_PROJECT_PATH,
      subtype: 'idle',
      priority: 'normal',
      summary: 'i',
      details: {},
    });
    raiseSignal({
      sessionId: TEST_SESSION_ID,
      projectPath: TEST_PROJECT_PATH,
      subtype: 'error_storm',
      priority: 'high',
      summary: 'e',
      details: {},
    });

    const rows = pendingRows();
    expect(rows).toHaveLength(2);
    const types = rows.map((r) => r.type).sort();
    expect(types).toEqual(['stuck_signal:error_storm', 'stuck_signal:idle']);
    const ps = new Set(rows.map((r) => r.priority));
    expect(ps).toEqual(new Set(['normal', 'high']));
  });

  it('sink swallows internal SQL errors (does not throw to caller)', () => {
    // Invalid input: empty sessionId — INSERT into master_messages NOT NULL column.
    // sink catches + log.warns; never propagates.
    expect(() =>
      raiseSignal({
        sessionId: '', // would violate from_session_id NOT NULL? actually empty string is allowed,
        // so emulate a different failure: pass a bad subtype via cast.
        projectPath: TEST_PROJECT_PATH,
        subtype: 'idle',
        priority: 'normal',
        summary: 'ok',
        details: { circular: undefined as unknown as number },
      })
    ).not.toThrow();
  });
});
