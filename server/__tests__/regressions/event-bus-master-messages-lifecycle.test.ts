// S3 Event Bus regression — Task 2.4.
//
// Asserts that master_messages mutators emit events:
//   - createMessage          → message_created
//   - markProcessing/Handled/dismissMessage → message_status_changed

import { db } from '@server/database/connection';
import { masterMessagesDb } from '@server/database/master-messages';

const TEST_SESSION_ID = `evbus-msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const TEST_PROJECT_PATH = `/tmp/evbus-msg-${Math.random().toString(36).slice(2, 8)}`;

interface EventsRow {
  event_type: string;
  session_id: string | null;
  project_path: string | null;
  source_pk: string | null;
  payload: string | null;
}

function rowsForSource(): EventsRow[] {
  return db
    .prepare(
      "SELECT event_type, session_id, project_path, source_pk, payload FROM events WHERE source = 'messages' AND session_id = ? ORDER BY id ASC"
    )
    .all(TEST_SESSION_ID) as EventsRow[];
}

function cleanup(): void {
  db.prepare('DELETE FROM events WHERE session_id = ?').run(TEST_SESSION_ID);
  db.prepare('DELETE FROM master_messages WHERE from_session_id = ?').run(TEST_SESSION_ID);
}

describe('regression: master_messages → messages events', () => {
  beforeAll(cleanup);
  afterAll(cleanup);
  beforeEach(() => {
    db.prepare('DELETE FROM events WHERE session_id = ?').run(TEST_SESSION_ID);
  });

  it('createMessage emits message_created', () => {
    const r = masterMessagesDb.createMessage(
      TEST_SESSION_ID,
      TEST_PROJECT_PATH,
      'question',
      'hello'
    );
    const e = rowsForSource();
    expect(e).toHaveLength(1);
    expect(e[0].event_type).toBe('message_created');
    expect(e[0].project_path).toBe(TEST_PROJECT_PATH);
    expect(e[0].source_pk).toBe(String(r.id));
    const payload = JSON.parse(e[0].payload ?? '{}') as Record<string, unknown>;
    expect(payload.type).toBe('question');
    expect(payload.status).toBe('pending');
  });

  it('markProcessing emits message_status_changed with status=processing', () => {
    const r = masterMessagesDb.createMessage(TEST_SESSION_ID, TEST_PROJECT_PATH, 'question', 'msg');
    db.prepare('DELETE FROM events WHERE session_id = ?').run(TEST_SESSION_ID);

    const id = Number(r.id);
    const ok = masterMessagesDb.markProcessing(id, 'master-x');
    expect(ok).toBe(true);
    const e = rowsForSource();
    expect(e).toHaveLength(1);
    expect(e[0].event_type).toBe('message_status_changed');
    expect(e[0].source_pk).toBe(String(id));
    const payload = JSON.parse(e[0].payload ?? '{}') as Record<string, unknown>;
    expect(payload.status).toBe('processing');
    expect(payload.handled_by).toBe('master-x');
  });

  it('markHandled emits message_status_changed with status=handled', () => {
    const r = masterMessagesDb.createMessage(TEST_SESSION_ID, TEST_PROJECT_PATH, 'question', 'msg');
    db.prepare('DELETE FROM events WHERE session_id = ?').run(TEST_SESSION_ID);

    masterMessagesDb.markHandled(Number(r.id), 'master-x', 'ok');
    const e = rowsForSource();
    expect(e).toHaveLength(1);
    expect(e[0].event_type).toBe('message_status_changed');
    const payload = JSON.parse(e[0].payload ?? '{}') as Record<string, unknown>;
    expect(payload.status).toBe('handled');
  });

  it('dismissMessage emits message_status_changed with status=dismissed', () => {
    const r = masterMessagesDb.createMessage(TEST_SESSION_ID, TEST_PROJECT_PATH, 'question', 'msg');
    db.prepare('DELETE FROM events WHERE session_id = ?').run(TEST_SESSION_ID);

    masterMessagesDb.dismissMessage(Number(r.id), 'master-x');
    const e = rowsForSource();
    expect(e).toHaveLength(1);
    expect(e[0].event_type).toBe('message_status_changed');
    const payload = JSON.parse(e[0].payload ?? '{}') as Record<string, unknown>;
    expect(payload.status).toBe('dismissed');
  });

  it('markProcessing on non-pending message emits nothing (UPDATE matches 0 rows)', () => {
    const r = masterMessagesDb.createMessage(TEST_SESSION_ID, TEST_PROJECT_PATH, 'question', 'msg');
    masterMessagesDb.markProcessing(Number(r.id), 'master-x'); // first call: pending → processing
    db.prepare('DELETE FROM events WHERE session_id = ?').run(TEST_SESSION_ID);

    // Second call: row is no longer pending, UPDATE WHERE status='pending' affects 0 rows.
    masterMessagesDb.markProcessing(Number(r.id), 'master-y');
    expect(rowsForSource()).toHaveLength(0);
  });
});
