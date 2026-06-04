// server/__tests__/regressions/stuck-signals-timed-out.test.ts

import { db } from '@server/database/connection';
import { createTimedOutDetector } from '@server/services/stuck-signals/timed-out';

import type { EventRow } from '@server/services/event-bus';
import type { StuckSignalsConfig } from '@server/services/stuck-signals/types';

const TAG = `stuck-to-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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
      "SELECT id, status, response, details FROM master_messages WHERE from_session_id = ? AND type = 'stuck_signal:timed_out' ORDER BY id ASC"
    )
    .all(SID) as Array<{ id: number; status: string; response: string | null; details: string }>;
}

function sessionEvent(eventType: string, createdAt: number): EventRow {
  return {
    id: 0,
    source: 'session',
    event_type: eventType,
    session_id: SID,
    project_path: PROJECT,
    source_pk: SID,
    payload: { app_session_id: SID, model: null, project_path: PROJECT },
    created_at: createdAt,
  };
}

describe('regression: timed-out detector', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('raises high-priority signal after timeout_minutes from session_created', () => {
    const det = createTimedOutDetector();
    const t0 = Date.now();
    det.onEvent(sessionEvent('session_created', t0), CFG);
    det.tick!(t0 + 21 * 60_000, CFG);

    const r = rows();
    expect(r).toHaveLength(1);
    expect(r[0].status).toBe('pending');
    const details = JSON.parse(r[0].details);
    expect(details.created_at).toBe(t0);
    expect(details.elapsed_minutes).toBe(21);
    expect(details.thresholds.timeout_minutes).toBe(20);

    const pri = db.prepare('SELECT priority FROM master_messages WHERE id = ?').get(r[0].id) as {
      priority: string;
    };
    expect(pri.priority).toBe('high');
  });

  it('does not raise twice for same session', () => {
    const det = createTimedOutDetector();
    const t0 = Date.now();
    det.onEvent(sessionEvent('session_created', t0), CFG);
    det.tick!(t0 + 21 * 60_000, CFG);
    det.tick!(t0 + 22 * 60_000, CFG);
    expect(rows().filter((r) => r.status === 'pending')).toHaveLength(1);
  });

  it('clears on session_completed', () => {
    const det = createTimedOutDetector();
    const t0 = Date.now();
    det.onEvent(sessionEvent('session_created', t0), CFG);
    det.tick!(t0 + 21 * 60_000, CFG);
    det.onEvent(sessionEvent('session_completed', t0 + 22 * 60_000), CFG);

    const r = rows();
    expect(r).toHaveLength(1);
    expect(r[0].status).toBe('handled');
    expect(r[0].response).toBe('recovered');
  });

  it('clears on session_aborted', () => {
    const det = createTimedOutDetector();
    const t0 = Date.now();
    det.onEvent(sessionEvent('session_created', t0), CFG);
    det.tick!(t0 + 21 * 60_000, CFG);
    det.onEvent(sessionEvent('session_aborted', t0 + 22 * 60_000), CFG);
    expect(rows()[0].status).toBe('handled');
  });

  it('no-ops on session_completed for unknown session (out-of-order replay)', () => {
    const det = createTimedOutDetector();
    expect(() => det.onEvent(sessionEvent('session_completed', Date.now()), CFG)).not.toThrow();
    expect(rows()).toHaveLength(0);
  });

  it('does not raise before timeout reached', () => {
    const det = createTimedOutDetector();
    const t0 = Date.now();
    det.onEvent(sessionEvent('session_created', t0), CFG);
    det.tick!(t0 + 19 * 60_000, CFG);
    expect(rows()).toHaveLength(0);
  });
});
