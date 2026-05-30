import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import Database from 'better-sqlite3';
import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

/**
 * Regression: Sprint 1 / I1 — Planner could not pull an Evaluator's
 * evaluation report when only the Generator's app session ID was on hand.
 * `harness_reports` writes the Evaluator's app session ID into `session_id`
 * and the Generator's into `related_session_id`; the previous
 * `getReportsBySession` query only looked at `session_id`, so a lookup keyed
 * on the Generator returned `[]` and surfaced as "No reports found" in the
 * PGE workflow. The fix in `harness-db.ts` falls back to
 * `related_session_id` when the primary lookup is empty.
 *
 * This test pins three contracts so the regression cannot return:
 *   1) by-session keyed on the report author (session_id column) still works.
 *   2) by-session keyed on the related role (related_session_id column) now
 *      returns the same row via the fallback.
 *   3) by-feature-list keyed on the FL ID returns every report under the FL
 *      regardless of role — the I1 fallback for callers who hold neither
 *      session ID.
 */

const BASE = testUtils.TEST_CONFIG.BASE_URL;
const HARNESS = '/api/internal/harness';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const SUFFIX = uniqueSuffix();
const GENERATOR_SID = `multikey-gen-${SUFFIX}`;
const EVALUATOR_SID = `multikey-eval-${SUFFIX}`;
const FL_ID = `fl-multikey-${SUFFIX}`;
const COMPLETION_RPT_ID = `rpt-multikey-comp-${SUFFIX}`;
const EVALUATION_RPT_ID = `rpt-multikey-eval-${SUFFIX}`;

function openServerDb(): Database.Database {
  const { dbPath } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  const conn = new Database(dbPath);
  conn.pragma('busy_timeout = 5000');
  return conn;
}

describe('Regression: harness report lookup falls back to related_session_id and FL ID', () => {
  let db: Database.Database;

  beforeAll(async () => {
    await testUtils.getAuthToken();

    // Seed app_sessions + harness_sessions + a feature list directly against
    // the test server's DB. The POST /harness/reports route rejects orphan
    // session ids (see harness-orphan-report.test.ts), so we must wire the
    // referential graph before submitting any reports.
    db = openServerDb();
    const insertAppSession = db.prepare(
      'INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)'
    );
    insertAppSession.run(GENERATOR_SID, '/tmp/test-project');
    insertAppSession.run(EVALUATOR_SID, '/tmp/test-project');

    db.prepare(
      'INSERT OR IGNORE INTO feature_lists (id, session_id, project_path, name) VALUES (?, ?, ?, ?)'
    ).run(FL_ID, GENERATOR_SID, '/tmp/test-project', 'Multi-key Lookup Regression FL');

    const insertHarnessSession = db.prepare(
      'INSERT OR IGNORE INTO harness_sessions (session_id, role, parent_session_id, feature_list_id) VALUES (?, ?, ?, ?)'
    );
    insertHarnessSession.run(GENERATOR_SID, 'generator', null, FL_ID);
    insertHarnessSession.run(EVALUATOR_SID, 'evaluator', GENERATOR_SID, FL_ID);

    // Submit a Generator completion report (session_id = Generator).
    await request(BASE)
      .post(`${HARNESS}/reports`)
      .send({
        id: COMPLETION_RPT_ID,
        sessionId: GENERATOR_SID,
        type: 'completion',
        featureListId: FL_ID,
        payload: { status: 'completed', taskDescription: 'multi-key fixture' },
      })
      .expect(201);

    // Submit an Evaluator evaluation report referencing the Generator
    // (session_id = Evaluator, related_session_id = Generator).
    await request(BASE)
      .post(`${HARNESS}/reports`)
      .send({
        id: EVALUATION_RPT_ID,
        sessionId: EVALUATOR_SID,
        type: 'evaluation',
        recommendation: 'approve',
        relatedSessionId: GENERATOR_SID,
        featureListId: FL_ID,
        payload: { overall: 'pass', phase1: { status: 'pass' } },
      })
      .expect(201);
  });

  afterAll(() => {
    if (!db) return;
    db.prepare('DELETE FROM harness_reports WHERE id IN (?, ?)').run(
      COMPLETION_RPT_ID,
      EVALUATION_RPT_ID
    );
    db.prepare('DELETE FROM harness_events WHERE feature_list_id = ?').run(FL_ID);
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

  it('returns the Evaluator report when keyed on the Evaluator session_id (back-compat / author key)', async () => {
    const res = await request(BASE)
      .get(`${HARNESS}/reports/by-session/${EVALUATOR_SID}`)
      .query({ type: 'evaluation' })
      .expect(200);

    const reports = res.body.data as Array<{ id: string; sessionId: string }>;
    expect(reports).toHaveLength(1);
    expect(reports[0].id).toBe(EVALUATION_RPT_ID);
    expect(reports[0].sessionId).toBe(EVALUATOR_SID);
  });

  it('falls back to related_session_id when keyed on the Generator session_id', async () => {
    // Generator is stored in related_session_id on the evaluation row. Without
    // the multi-key fallback this returned [], surfacing as "No reports found".
    const res = await request(BASE)
      .get(`${HARNESS}/reports/by-session/${GENERATOR_SID}`)
      .query({ type: 'evaluation' })
      .expect(200);

    const reports = res.body.data as Array<{
      id: string;
      relatedSessionId: string | null;
      recommendation?: string;
    }>;
    expect(reports).toHaveLength(1);
    expect(reports[0].id).toBe(EVALUATION_RPT_ID);
    expect(reports[0].relatedSessionId).toBe(GENERATOR_SID);
    expect(reports[0].recommendation).toBe('approve');
  });

  it('listReportsByFeatureList returns every report under the FL across roles', async () => {
    // No type filter — must return both the Generator completion AND the
    // Evaluator evaluation reports, sorted newest-first.
    const res = await request(BASE).get(`${HARNESS}/reports/by-feature-list/${FL_ID}`).expect(200);

    const reports = res.body.data as Array<{ id: string; type: string }>;
    const ids = reports.map((r) => r.id).sort();
    expect(ids).toEqual([COMPLETION_RPT_ID, EVALUATION_RPT_ID].sort());
    const types = new Set(reports.map((r) => r.type));
    expect(types.has('completion')).toBe(true);
    expect(types.has('evaluation')).toBe(true);

    // Type filter forwarded into the SQL query.
    const filtered = await request(BASE)
      .get(`${HARNESS}/reports/by-feature-list/${FL_ID}`)
      .query({ type: 'evaluation' })
      .expect(200);
    const filteredIds = (filtered.body.data as Array<{ id: string }>).map((r) => r.id);
    expect(filteredIds).toEqual([EVALUATION_RPT_ID]);
  });
});
