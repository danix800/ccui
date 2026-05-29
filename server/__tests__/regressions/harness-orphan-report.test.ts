import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import Database from 'better-sqlite3';
import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

/**
 * Regression: POST /harness/reports accepted reports whose session_id (and
 * related_session_id) did not correspond to any harness_sessions row. This
 * produced orphan rpt-* rows that surfaced as ghosts in the UI and that no
 * cycle summary could attribute back to a Generator/Evaluator session.
 *
 * Fix: validate session_id (always) and related_session_id (when present)
 * against harness_sessions; reject with 404 + { error, missing } when the
 * referenced session does not exist. happy path with both ids existing
 * remains 201.
 */

const BASE = testUtils.TEST_CONFIG.BASE_URL;
const HARNESS = '/api/internal/harness';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');

const GENERATOR_SID = 'orphan-test-generator';
const EVALUATOR_SID = 'orphan-test-evaluator';
const FL_ID = 'fl-orphan-report-test';

function uniqueId(prefix = 'rpt') {
  return `${prefix}-regress-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function openServerDb(): Database.Database {
  const { dbPath } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  const conn = new Database(dbPath);
  conn.pragma('busy_timeout = 5000');
  return conn;
}

describe('Regression: POST /harness/reports rejects orphan session ids', () => {
  let db: Database.Database;

  beforeAll(async () => {
    await testUtils.getAuthToken();

    // Seed app_sessions + harness_sessions + a minimal feature_list directly
    // against the test server's DB. fl_create's HTTP path would also work for
    // the feature list, but harness_sessions has no public POST endpoint, so
    // we go direct here.
    db = openServerDb();
    const insertAppSession = db.prepare(
      'INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)'
    );
    insertAppSession.run(GENERATOR_SID, '/tmp/test-project');
    insertAppSession.run(EVALUATOR_SID, '/tmp/test-project');

    // Create a feature list to use for the happy-path featureListId
    db.prepare(
      'INSERT OR IGNORE INTO feature_lists (id, session_id, project_path, name) VALUES (?, ?, ?, ?)'
    ).run(FL_ID, GENERATOR_SID, '/tmp/test-project', 'Orphan Report Test FL');

    const insertHarnessSession = db.prepare(
      'INSERT OR IGNORE INTO harness_sessions (session_id, role, parent_session_id, feature_list_id) VALUES (?, ?, ?, ?)'
    );
    insertHarnessSession.run(GENERATOR_SID, 'generator', null, FL_ID);
    insertHarnessSession.run(EVALUATOR_SID, 'evaluator', GENERATOR_SID, FL_ID);
  });

  afterAll(() => {
    if (!db) return;
    db.prepare('DELETE FROM harness_reports WHERE session_id IN (?, ?)').run(
      GENERATOR_SID,
      EVALUATOR_SID
    );
    db.prepare('DELETE FROM harness_sessions WHERE session_id IN (?, ?)').run(
      GENERATOR_SID,
      EVALUATOR_SID
    );
    db.prepare('DELETE FROM feature_lists WHERE id = ?').run(FL_ID);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id IN (?, ?)').run(
      GENERATOR_SID,
      EVALUATOR_SID
    );
    db.close();
  });

  it('returns 404 with missing=session_id when session_id does not exist', async () => {
    const reportId = uniqueId();
    const res = await request(BASE)
      .post(`${HARNESS}/reports`)
      .send({
        id: reportId,
        sessionId: 'does-not-exist-generator-sid',
        type: 'completion',
        payload: { status: 'completed', taskDescription: 'noop' },
      })
      .expect(404);

    expect(res.body.error).toBe('session not found');
    expect(res.body.missing).toBe('session_id');

    // No row should have been written
    const row = db.prepare('SELECT id FROM harness_reports WHERE id = ?').get(reportId) as
      | { id?: string }
      | undefined;
    expect(row).toBeUndefined();
  });

  it('returns 404 with missing=related_session_id when related_session_id does not exist', async () => {
    const reportId = uniqueId();
    const res = await request(BASE)
      .post(`${HARNESS}/reports`)
      .send({
        id: reportId,
        sessionId: EVALUATOR_SID,
        type: 'evaluation',
        recommendation: 'approve',
        relatedSessionId: 'does-not-exist-related-sid',
        payload: { overall: 'pass', phase1: { status: 'pass' } },
      })
      .expect(404);

    expect(res.body.error).toBe('session not found');
    expect(res.body.missing).toBe('related_session_id');

    const row = db.prepare('SELECT id FROM harness_reports WHERE id = ?').get(reportId) as
      | { id?: string }
      | undefined;
    expect(row).toBeUndefined();
  });

  it('accepts a report with valid session_id and related_session_id (happy path)', async () => {
    const reportId = uniqueId();
    const res = await request(BASE)
      .post(`${HARNESS}/reports`)
      .send({
        id: reportId,
        sessionId: EVALUATOR_SID,
        type: 'evaluation',
        recommendation: 'approve',
        relatedSessionId: GENERATOR_SID,
        featureListId: FL_ID,
        payload: { overall: 'pass', phase1: { status: 'pass' } },
      })
      .expect(201);

    expect(res.body.success).toBe(true);
    expect(res.body.data.id).toBe(reportId);

    // Row should have been written
    const row = db
      .prepare('SELECT id, session_id, related_session_id FROM harness_reports WHERE id = ?')
      .get(reportId) as { id: string; session_id: string; related_session_id: string } | undefined;
    expect(row).toBeDefined();
    expect(row?.session_id).toBe(EVALUATOR_SID);
    expect(row?.related_session_id).toBe(GENERATOR_SID);
  });
});
