// server/__tests__/regressions/conductor-context.test.ts
//
// S5 Task 2.4 — §8 context builder.
//
// Verifies:
//   (a) session_missing=true when no row exists in app_sessions for the
//       target session_id (this is what the prompt template uses to render
//       the orphan warning per §8).
//   (b) recent_events array is capped to cfg.max_context_events even when
//       many more events exist for the same session.
//
// Schema notes:
//   - The actual sessions table is `app_sessions` (PK app_session_id), not a
//     `sessions` table — the plan's pseudo-code uses `sessions` but the
//     plan's own Self-Review §3 explicitly tells the implementer to verify
//     the real schema first; we use `app_sessions`.
//   - events.created_at is INTEGER (epoch ms), not a datetime string.

import { db } from '@server/database/connection';
import { buildContext } from '@server/services/conductor/context';

import type { ConductorConfig } from '@server/services/conductor/config';
import type { HydratedSignal } from '@server/services/conductor/types';

const TAG = `conductor-ctx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const SID = `${TAG}-sess`;
const MISSING_SID = `${TAG}-missing`;
const PROJECT = `/tmp/${TAG}`;

function cleanup(): void {
  db.prepare('DELETE FROM events WHERE session_id IN (?, ?)').run(SID, MISSING_SID);
  db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(SID);
}

const CFG: ConductorConfig = {
  enabled: true,
  debounce_seconds: 10,
  dedup_window_seconds: 300,
  model_high: 'claude-opus-4-7',
  model_normal: 'claude-sonnet-4-6',
  max_context_events: 5,
  max_context_chat_messages: 5,
  shutdown_grace_seconds: 5,
};

function mk(session_id: string, source_signal_id: number): HydratedSignal {
  return {
    source_signal_id,
    session_id,
    project_path: PROJECT,
    payload_type: 'stuck_signal:idle',
    priority: 'normal',
    summary: 's',
    received_at: Date.now(),
    details: { idle_seconds: 1800 },
  };
}

describe('regression: conductor context', () => {
  beforeEach(cleanup);
  afterEach(cleanup);

  it('sets session_missing=true when the target session row is absent', async () => {
    const ctx = await buildContext([mk(MISSING_SID, 1)], CFG);
    expect(ctx.session_missing).toBe(true);
    expect(ctx.target_session_id).toBe(MISSING_SID);
    expect(ctx.target_project_path).toBe(PROJECT);
  });

  it('caps recent_events to max_context_events', async () => {
    // Insert the app_sessions row so session_missing=false on this assertion.
    db.prepare(
      `INSERT INTO app_sessions (app_session_id, project_path, provider, updated_at)
       VALUES (?, ?, 'claude', CURRENT_TIMESTAMP)`
    ).run(SID, PROJECT);

    // Insert 20 events for the target session, then verify cap to 5.
    const insert = db.prepare(
      `INSERT INTO events (source, event_type, session_id, project_path, source_pk, payload, created_at)
       VALUES ('tasks','todo_in_progress',?,?,?,?,?)`
    );
    for (let i = 0; i < 20; i++) {
      insert.run(SID, PROJECT, `t${i}`, '{}', Date.now() + i);
    }

    const ctx = await buildContext([mk(SID, 1)], CFG);
    expect(ctx.session_missing).toBe(false);
    expect(ctx.recent_events.length).toBeLessThanOrEqual(CFG.max_context_events);
    expect(ctx.recent_events.length).toBe(CFG.max_context_events);
  });
});
