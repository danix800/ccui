// server/__tests__/regressions/stuck-signals-retry-loop.test.ts

import { db } from '@server/database/connection';
import { createRetryLoopDetector } from '@server/services/stuck-signals/retry-loop';

import type { EventRow } from '@server/services/event-bus';
import type { StuckSignalsConfig } from '@server/services/stuck-signals/types';

const TAG = `stuck-retry-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const SID = `${TAG}-sess`;
const PROJECT = `/tmp/${TAG}`;

const CFG: StuckSignalsConfig = {
  idle_minutes: 30,
  retry_loop_k: 3,
  retry_loop_window_minutes: 30,
  timeout_minutes: 20,
  error_storm_count: 5,
  error_storm_window_minutes: 10,
};

function cleanup(): void {
  db.prepare('DELETE FROM master_messages WHERE from_session_id = ?').run(SID);
}

function pending() {
  return db
    .prepare(
      "SELECT id, summary, details FROM master_messages WHERE from_session_id = ? AND type = 'stuck_signal:retry_loop' AND status = 'pending'"
    )
    .all(SID) as Array<{ id: number; summary: string; details: string }>;
}

function flip(
  taskId: string,
  content: string,
  from: string,
  to: string,
  eventType: string,
  createdAt: number
): EventRow {
  return {
    id: 0,
    source: 'tasks',
    event_type: eventType,
    session_id: SID,
    project_path: PROJECT,
    source_pk: taskId,
    payload: { task_id: taskId, content, from_status: from, to_status: to },
    created_at: createdAt,
  };
}

describe('regression: retry-loop detector', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('raises after K flips of same task within window', () => {
    const det = createRetryLoopDetector();
    const t0 = Date.now();
    det.onEvent(flip('t1', 'Run tests', 'pending', 'in_progress', 'todo_in_progress', t0), CFG);
    det.onEvent(
      flip('t1', 'Run tests', 'in_progress', 'completed', 'todo_completed', t0 + 60_000),
      CFG
    );
    // 2 flips — not yet at K=3.
    expect(pending()).toHaveLength(0);

    det.onEvent(
      flip('t1', 'Run tests', 'completed', 'in_progress', 'todo_in_progress', t0 + 120_000),
      CFG
    );
    const rows = pending();
    expect(rows).toHaveLength(1);
    const details = JSON.parse(rows[0].details);
    expect(details.task_id).toBe('t1');
    expect(details.flip_count).toBeGreaterThanOrEqual(3);
    expect(Array.isArray(details.flip_history)).toBe(true);
    expect(details.thresholds.k).toBe(3);
    expect(details.thresholds.window_minutes).toBe(30);
  });

  it('ignores todo_created (not a status flip)', () => {
    const det = createRetryLoopDetector();
    const t0 = Date.now();
    det.onEvent(flip('t1', 'x', 'pending', 'pending', 'todo_created', t0), CFG);
    det.onEvent(flip('t1', 'x', 'pending', 'pending', 'todo_created', t0 + 1), CFG);
    det.onEvent(flip('t1', 'x', 'pending', 'pending', 'todo_created', t0 + 2), CFG);
    expect(pending()).toHaveLength(0);
  });

  it('expires old flips outside the window and does NOT raise', () => {
    const det = createRetryLoopDetector();
    const t0 = Date.now();
    // Two old flips outside the 30-min window.
    det.onEvent(flip('t1', 'x', 'a', 'b', 'todo_in_progress', t0), CFG);
    det.onEvent(flip('t1', 'x', 'b', 'a', 'todo_completed', t0 + 1), CFG);
    // One recent flip — total in-window count is 1.
    det.onEvent(flip('t1', 'x', 'a', 'b', 'todo_in_progress', t0 + 35 * 60_000), CFG);
    expect(pending()).toHaveLength(0);
  });

  it('clears the signal once all flips have aged out of the window', () => {
    const det = createRetryLoopDetector();
    const t0 = Date.now();
    det.onEvent(flip('t1', 'x', 'a', 'b', 'todo_in_progress', t0), CFG);
    det.onEvent(flip('t1', 'x', 'b', 'a', 'todo_completed', t0 + 1), CFG);
    det.onEvent(flip('t1', 'x', 'a', 'b', 'todo_in_progress', t0 + 2), CFG);
    expect(pending()).toHaveLength(1);

    // A flip far enough in the future expires all 3 prior flips.
    det.onEvent(flip('t2', 'y', 'a', 'b', 'todo_in_progress', t0 + 31 * 60_000), CFG);

    // Pending row for t1 should be handled (cleared).
    const rows = db
      .prepare(
        "SELECT id, status, response FROM master_messages WHERE from_session_id = ? AND type = 'stuck_signal:retry_loop' ORDER BY id ASC"
      )
      .all(SID) as Array<{ id: number; status: string; response: string | null }>;
    expect(rows[0].status).toBe('handled');
    expect(rows[0].response).toBe('recovered');
  });

  it('tracks different tasks separately within the same session', () => {
    const det = createRetryLoopDetector();
    const t0 = Date.now();
    // t1 reaches K=3
    det.onEvent(flip('t1', 'x', 'a', 'b', 'todo_in_progress', t0), CFG);
    det.onEvent(flip('t1', 'x', 'b', 'a', 'todo_completed', t0 + 1), CFG);
    det.onEvent(flip('t1', 'x', 'a', 'b', 'todo_in_progress', t0 + 2), CFG);
    // t2 only has 1 flip — separate accounting
    det.onEvent(flip('t2', 'y', 'a', 'b', 'todo_in_progress', t0 + 3), CFG);

    const rows = pending();
    expect(rows).toHaveLength(1);
    const details = JSON.parse(rows[0].details);
    expect(details.task_id).toBe('t1');
  });
});
