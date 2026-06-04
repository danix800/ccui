// server/__tests__/regressions/stuck-signals-error-storm.test.ts

import { db } from '@server/database/connection';
import { createErrorStormDetector } from '@server/services/stuck-signals/error-storm';

import type { EventRow } from '@server/services/event-bus';
import type { StuckSignalsConfig } from '@server/services/stuck-signals/types';

const TAG = `stuck-es-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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

function rows() {
  return db
    .prepare(
      "SELECT id, status, response, details, priority FROM master_messages WHERE from_session_id = ? AND type = 'stuck_signal:error_storm' ORDER BY id ASC"
    )
    .all(SID) as Array<{
    id: number;
    status: string;
    response: string | null;
    details: string;
    priority: string;
  }>;
}

function failure(
  source: 'harness' | 'scheduler',
  eventType: string,
  createdAt: number,
  sourcePk = '1'
): EventRow {
  return {
    id: 0,
    source,
    event_type: eventType,
    session_id: SID,
    project_path: PROJECT,
    source_pk: sourcePk,
    payload: {},
    created_at: createdAt,
  };
}

describe('regression: error-storm detector', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('raises high-priority signal after error_storm_count failures within window', () => {
    const det = createErrorStormDetector();
    const t0 = Date.now();
    for (let i = 0; i < 5; i++) {
      det.onEvent(failure('scheduler', 'job_failed', t0 + i * 60_000), CFG);
    }
    const r = rows();
    expect(r).toHaveLength(1);
    expect(r[0].status).toBe('pending');
    expect(r[0].priority).toBe('high');
    const details = JSON.parse(r[0].details);
    expect(details.failure_count).toBeGreaterThanOrEqual(5);
    expect(details.failure_types['scheduler.job_failed']).toBe(5);
    expect(Array.isArray(details.recent_failures)).toBe(true);
    expect(details.recent_failures.length).toBeLessThanOrEqual(5);
    expect(details.thresholds.count).toBe(5);
    expect(details.thresholds.window_minutes).toBe(10);
  });

  it('mixed-source failures all count toward threshold', () => {
    const det = createErrorStormDetector();
    const t0 = Date.now();
    det.onEvent(failure('scheduler', 'job_failed', t0), CFG);
    det.onEvent(failure('harness', 'session_timeout', t0 + 1_000), CFG);
    det.onEvent(failure('harness', 'evaluator_handoff_stale', t0 + 2_000), CFG);
    det.onEvent(failure('harness', 'planner_orphaned', t0 + 3_000), CFG);
    det.onEvent(failure('harness', 'max_iterations_reached', t0 + 4_000), CFG);
    expect(rows()).toHaveLength(1);
  });

  it('does not count auto_heal_triggered or completion_submitted', () => {
    const det = createErrorStormDetector();
    const t0 = Date.now();
    for (let i = 0; i < 10; i++) {
      det.onEvent(failure('harness', 'auto_heal_triggered', t0 + i * 1_000), CFG);
      det.onEvent(failure('harness', 'completion_submitted', t0 + i * 1_000 + 500), CFG);
    }
    expect(rows()).toHaveLength(0);
  });

  it('clears once window-old failures expire below threshold', () => {
    const det = createErrorStormDetector();
    const t0 = Date.now();
    for (let i = 0; i < 5; i++) {
      det.onEvent(failure('scheduler', 'job_failed', t0 + i * 1_000), CFG);
    }
    expect(rows()).toHaveLength(1);

    // 11 minutes later — all prior failures aged out by prune. Send a fresh
    // failure to trigger the onEvent flow's prune+clear evaluation.
    det.onEvent(failure('scheduler', 'job_failed', t0 + 11 * 60_000), CFG);

    const r = rows();
    expect(r[0].status).toBe('handled');
    expect(r[0].response).toBe('recovered');
  });

  it('keeps a single pending row per session across mixed types', () => {
    const det = createErrorStormDetector();
    const t0 = Date.now();
    det.onEvent(failure('scheduler', 'job_failed', t0), CFG);
    det.onEvent(failure('scheduler', 'job_failed', t0 + 1), CFG);
    det.onEvent(failure('harness', 'session_timeout', t0 + 2), CFG);
    det.onEvent(failure('harness', 'planner_orphaned', t0 + 3), CFG);
    det.onEvent(failure('harness', 'completion_after_delete', t0 + 4), CFG);
    // 6th failure: confirms dedup UPDATE (not duplicate INSERT).
    det.onEvent(failure('scheduler', 'job_failed', t0 + 5), CFG);

    const r = rows();
    expect(r.filter((x) => x.status === 'pending')).toHaveLength(1);
    const details = JSON.parse(r[0].details);
    expect(details.tick_count).toBeGreaterThanOrEqual(2);
  });
});
