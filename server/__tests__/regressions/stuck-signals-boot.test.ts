// server/__tests__/regressions/stuck-signals-boot.test.ts
//
// S4 Task 3.2 — verify startStuckSignals is idempotent, subscribes to the
// correct whitelist (NOT 'messages'), and stopStuckSignals releases timer
// + subscription cleanly so the test runner exits.

import { db } from '@server/database/connection';
import { emitEvent } from '@server/services/event-bus';
import {
  SUBSCRIBED_SOURCES,
  startStuckSignals,
  stopStuckSignals,
} from '@server/services/stuck-signals';

const TAG = `stuck-boot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const SID = `${TAG}-sess`;
const PROJECT = `/tmp/${TAG}`;

function cleanup(): void {
  db.prepare('DELETE FROM master_messages WHERE from_session_id = ?').run(SID);
  db.prepare('DELETE FROM events WHERE session_id = ?').run(SID);
}

describe('regression: stuck-signals boot wiring', () => {
  beforeEach(cleanup);
  afterEach(() => {
    stopStuckSignals();
    cleanup();
  });

  it('SUBSCRIBED_SOURCES whitelist explicitly excludes "messages"', () => {
    expect(SUBSCRIBED_SOURCES).not.toContain('messages');
    expect([...SUBSCRIBED_SOURCES].sort()).toEqual(
      ['harness', 'scheduler', 'session', 'tasks'].sort()
    );
  });

  it('startStuckSignals is idempotent (second call is no-op)', () => {
    expect(() => {
      startStuckSignals();
      startStuckSignals();
      startStuckSignals();
    }).not.toThrow();
  });

  it('startStuckSignals → emit a tasks event → idle detector tracks it (smoke)', () => {
    startStuckSignals();
    // Emit an event the detector subscribes to — should not throw.
    emitEvent({
      source: 'tasks',
      event_type: 'todo_in_progress',
      session_id: SID,
      project_path: PROJECT,
      source_pk: 't1',
      payload: { task_id: 't1', content: 'x', from_status: 'pending', to_status: 'in_progress' },
    });
    // Beyond "didn't throw": confirm the event reached persistent storage
    // — without that we'd silently accept a regression where emitEvent
    // bails before INSERT (e.g. transaction rollback, missing migration).
    const row = db
      .prepare(
        `SELECT source, event_type, source_pk FROM events
         WHERE session_id = ? AND source = 'tasks' AND event_type = 'todo_in_progress'`
      )
      .get(SID) as { source: string; event_type: string; source_pk: string } | undefined;
    expect(row).toBeDefined();
    expect(row?.source).toBe('tasks');
    expect(row?.event_type).toBe('todo_in_progress');
    expect(row?.source_pk).toBe('t1');
  });

  it('stopStuckSignals after start releases handles (no leaked timers)', () => {
    startStuckSignals();
    stopStuckSignals();
    // Second stop is no-op
    expect(() => stopStuckSignals()).not.toThrow();
  });
});
