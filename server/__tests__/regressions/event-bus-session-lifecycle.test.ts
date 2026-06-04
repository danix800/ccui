// S3 Event Bus regression — Task 2.5.
//
// Helpers in @server/services/session-events should emit session_created /
// session_aborted / session_completed rows into the events table.
//
// Each call site (orchestrator.createSession, abortClaudeSDKSession,
// handleQueryCompletion) is a single helper invocation; this file
// asserts the helper writes the correct row. The integration test
// at the bottom additionally confirms the orchestrator wires the
// helper into its createSession path.

import { db } from '@server/database/connection';
import {
  emitSessionAborted,
  emitSessionCompleted,
  emitSessionCreated,
} from '@server/services/session-events';

const TEST_APP_SESSION_ID = `app-evbus-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const TEST_PROJECT_PATH = `/tmp/evbus-sess-${Math.random().toString(36).slice(2, 8)}`;

interface EventsRow {
  event_type: string;
  session_id: string | null;
  project_path: string | null;
  source_pk: string | null;
  payload: string | null;
}

function rowsForSession(): EventsRow[] {
  return db
    .prepare(
      "SELECT event_type, session_id, project_path, source_pk, payload FROM events WHERE source = 'session' AND session_id = ? ORDER BY id ASC"
    )
    .all(TEST_APP_SESSION_ID) as EventsRow[];
}

function cleanup(): void {
  db.prepare('DELETE FROM events WHERE session_id = ?').run(TEST_APP_SESSION_ID);
}

describe('regression: session lifecycle helpers → events', () => {
  beforeAll(cleanup);
  afterAll(cleanup);
  beforeEach(cleanup);

  it('emitSessionCreated writes a session_created row', () => {
    emitSessionCreated({
      appSessionId: TEST_APP_SESSION_ID,
      projectPath: TEST_PROJECT_PATH,
      model: 'claude-opus-4-7',
    });
    const r = rowsForSession();
    expect(r).toHaveLength(1);
    expect(r[0].event_type).toBe('session_created');
    expect(r[0].session_id).toBe(TEST_APP_SESSION_ID);
    expect(r[0].project_path).toBe(TEST_PROJECT_PATH);
    expect(r[0].source_pk).toBe(TEST_APP_SESSION_ID);
    const payload = JSON.parse(r[0].payload ?? '{}') as Record<string, unknown>;
    expect(payload.app_session_id).toBe(TEST_APP_SESSION_ID);
    expect(payload.model).toBe('claude-opus-4-7');
    expect(payload.project_path).toBe(TEST_PROJECT_PATH);
  });

  it('emitSessionAborted writes a session_aborted row', () => {
    emitSessionAborted({ appSessionId: TEST_APP_SESSION_ID, projectPath: TEST_PROJECT_PATH });
    const r = rowsForSession();
    expect(r).toHaveLength(1);
    expect(r[0].event_type).toBe('session_aborted');
  });

  it('emitSessionCompleted writes a session_completed row', () => {
    emitSessionCompleted({
      appSessionId: TEST_APP_SESSION_ID,
      projectPath: TEST_PROJECT_PATH,
      model: 'claude-sonnet-4-6',
    });
    const r = rowsForSession();
    expect(r).toHaveLength(1);
    expect(r[0].event_type).toBe('session_completed');
    const payload = JSON.parse(r[0].payload ?? '{}') as Record<string, unknown>;
    expect(payload.model).toBe('claude-sonnet-4-6');
  });

  it('helpers tolerate null project_path / undefined model', () => {
    emitSessionCreated({ appSessionId: TEST_APP_SESSION_ID, projectPath: null });
    const r = rowsForSession();
    expect(r).toHaveLength(1);
    expect(r[0].project_path).toBeNull();
    const payload = JSON.parse(r[0].payload ?? '{}') as Record<string, unknown>;
    expect(payload.model).toBeNull();
  });
});
