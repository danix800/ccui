// server/__tests__/regressions/stuck-signals-idle.test.ts

import { db } from '@server/database/connection';
import { createIdleDetector } from '@server/services/stuck-signals/idle';

import type { EventRow } from '@server/services/event-bus';
import type { StuckSignalsConfig } from '@server/services/stuck-signals/types';

const TAG = `stuck-idle-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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

function pendingType(type: string) {
  return db
    .prepare(
      "SELECT id, summary, details FROM master_messages WHERE from_session_id = ? AND type = ? AND status = 'pending'"
    )
    .all(SID, type) as Array<{ id: number; summary: string; details: string }>;
}

function allRowsByType(type: string) {
  return db
    .prepare(
      'SELECT id, status, response FROM master_messages WHERE from_session_id = ? AND type = ? ORDER BY id ASC'
    )
    .all(SID, type) as Array<{ id: number; status: string; response: string | null }>;
}

function taskEvent(
  eventType: string,
  taskId: string,
  fromStatus: string,
  toStatus: string,
  createdAt: number
): EventRow {
  return {
    id: 0,
    source: 'tasks',
    event_type: eventType,
    session_id: SID,
    project_path: PROJECT,
    source_pk: taskId,
    payload: {
      task_id: taskId,
      content: 'task-content',
      from_status: fromStatus,
      to_status: toStatus,
    },
    created_at: createdAt,
  };
}

describe('regression: idle detector', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('raises on tick when in_progress > 0 and idle_minutes elapsed since last activity', () => {
    const det = createIdleDetector();
    const t0 = Date.now();

    det.onEvent(taskEvent('todo_in_progress', 'task-1', 'pending', 'in_progress', t0), CFG);
    // Still inside idle window.
    det.tick!(t0 + 10 * 60_000, CFG);
    expect(pendingType('stuck_signal:idle')).toHaveLength(0);

    // Past idle threshold.
    det.tick!(t0 + 31 * 60_000, CFG);
    const rows = pendingType('stuck_signal:idle');
    expect(rows).toHaveLength(1);
    const details = JSON.parse(rows[0].details);
    expect(details.in_progress_task_count).toBe(1);
    expect(details.thresholds.idle_minutes).toBe(30);
  });

  it('does not raise when in_progress_task_count is 0', () => {
    const det = createIdleDetector();
    const t0 = Date.now();
    // session_created event lands without any in-progress tasks
    det.onEvent(
      {
        id: 0,
        source: 'session',
        event_type: 'session_created',
        session_id: SID,
        project_path: PROJECT,
        source_pk: SID,
        payload: { app_session_id: SID, model: null, project_path: PROJECT },
        created_at: t0,
      },
      CFG
    );
    det.tick!(t0 + 60 * 60_000, CFG);
    expect(pendingType('stuck_signal:idle')).toHaveLength(0);
  });

  it('clears the signal when a new event arrives after raise', () => {
    const det = createIdleDetector();
    const t0 = Date.now();
    det.onEvent(taskEvent('todo_in_progress', 'task-1', 'pending', 'in_progress', t0), CFG);
    det.tick!(t0 + 31 * 60_000, CFG);
    expect(pendingType('stuck_signal:idle')).toHaveLength(1);

    // Any new event for the session resets idle.
    det.onEvent(
      {
        id: 0,
        source: 'harness',
        event_type: 'evaluator_decision',
        session_id: SID,
        project_path: PROJECT,
        source_pk: null,
        payload: {},
        created_at: t0 + 32 * 60_000,
      },
      CFG
    );

    const rows = allRowsByType('stuck_signal:idle');
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('handled');
    expect(rows[0].response).toBe('recovered');
  });

  it('uses Set<task_id> so duplicate todo_in_progress for same task does not double-count', () => {
    const det = createIdleDetector();
    const t0 = Date.now();
    det.onEvent(taskEvent('todo_in_progress', 'task-1', 'pending', 'in_progress', t0), CFG);
    det.onEvent(taskEvent('todo_in_progress', 'task-1', 'pending', 'in_progress', t0 + 1), CFG);
    det.tick!(t0 + 31 * 60_000 + 2, CFG);
    const rows = pendingType('stuck_signal:idle');
    expect(rows).toHaveLength(1);
    const details = JSON.parse(rows[0].details);
    expect(details.in_progress_task_count).toBe(1);
  });

  it('decrements on todo_completed and stops raising when set empties', () => {
    const det = createIdleDetector();
    const t0 = Date.now();
    det.onEvent(taskEvent('todo_in_progress', 'task-1', 'pending', 'in_progress', t0), CFG);
    det.onEvent(taskEvent('todo_completed', 'task-1', 'in_progress', 'completed', t0 + 1), CFG);
    det.tick!(t0 + 31 * 60_000, CFG);
    expect(pendingType('stuck_signal:idle')).toHaveLength(0);
  });

  it('onSessionEnd clears state and any pending signal', () => {
    const det = createIdleDetector();
    const t0 = Date.now();
    det.onEvent(taskEvent('todo_in_progress', 'task-1', 'pending', 'in_progress', t0), CFG);
    det.tick!(t0 + 31 * 60_000, CFG);
    expect(pendingType('stuck_signal:idle')).toHaveLength(1);

    det.onSessionEnd!(SID);

    const rows = allRowsByType('stuck_signal:idle');
    expect(rows[0].status).toBe('handled');
    // After cleanup, subsequent tick should not re-raise (Map entry gone).
    det.tick!(t0 + 62 * 60_000, CFG);
    expect(pendingType('stuck_signal:idle')).toHaveLength(0);
  });
});
