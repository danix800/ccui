/**
 * Regression: MI-009 — after fl_delete, a Generator that has already
 * finished its work should still be able to land its completion report.
 * Acceptance:
 *   - report_gen(type=completion, featureListId=<deleted-fl>) → 201
 *   - report_gen(type=evaluation, featureListId=<deleted-fl>) → 404
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { jest, describe, it, expect, beforeAll } from '@jest/globals';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

jest.unstable_mockModule('@server/services/session-orchestrator', () => ({
  getSessionOrchestrator: () => ({
    createSession: jest.fn(),
    sendMessage: jest.fn(),
    getPendingRequest: jest.fn(),
    setBroadcaster: jest.fn(),
  }),
}));

const { harnessDb } = await import('@server/harness/database/harness-db');
const { db } = await import('@server/database/connection');
const createHarnessRouter = (await import('@server/harness/routes/harness')).default;

describe('MI-009: report_gen tolerates soft-deleted FL', () => {
  const flId = `fl-mi009-report-${Date.now()}`;
  const genSessionId = `app-gen-mi009-${Date.now()}`;
  const evalSessionId = `app-eval-mi009-${Date.now()}`;

  beforeAll(() => {
    // Create FL with one item.
    harnessDb.createFeatureList({
      id: flId,
      sessionId: 'sess-parent-mi009',
      projectPath: '/tmp/proj',
      name: 'fl-mi009-report',
      maxIterations: 3,
      features: [{ name: 'i1', acceptanceCriteria: 'a' }],
    });

    // Seed app_sessions + harness_sessions for Generator and Evaluator.
    // We deliberately leave feature_list_id NULL so softDeleteFeatureList
    // does NOT cascade-delete these rows along with the FL — the route
    // must see the sessions as live to even reach the FL-existence check.
    const insertApp = db.prepare(
      'INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)'
    );
    insertApp.run(genSessionId, '/tmp/proj');
    insertApp.run(evalSessionId, '/tmp/proj');

    harnessDb.createHarnessSession({
      sessionId: genSessionId,
      role: 'generator',
      featureListId: null,
    });
    harnessDb.createHarnessSession({
      sessionId: evalSessionId,
      role: 'evaluator',
      featureListId: null,
    });

    // Now soft-delete the FL.
    harnessDb.softDeleteFeatureList(flId);
  });

  it('accepts completion report on deleted FL; rejects evaluation', async () => {
    const express = (await import('express')).default;
    const app = express();
    app.use(express.json());
    app.use(
      '/api/internal',
      createHarnessRouter({
        localhostOnly: (_req, _res, next) => next(),
      })
    );
    const request = (await import('supertest')).default;

    const completion = await request(app)
      .post('/api/internal/harness/reports')
      .send({
        id: `rpt-mi009-${Date.now()}`,
        sessionId: genSessionId,
        type: 'completion',
        payload: {
          taskDescription: 'MI-009 regression — completion after FL soft-delete',
          status: 'completed',
          selfEvaluation: { eslint: 'pass', typecheck: 'pass', test: 'pass' },
          outputs: ['server/harness/database/harness-db.ts'],
          knownIssues: [],
          specDriftDeclared: true,
          noChangesIntended: true,
        },
        featureListId: flId,
      });
    expect(completion.status).toBe(201);

    // A 'completion_after_delete' event should have been recorded.
    const events = db
      .prepare(
        "SELECT event_type FROM harness_events WHERE feature_list_id = ? AND event_type = 'completion_after_delete'"
      )
      .all(flId) as Array<{ event_type: string }>;
    expect(events.length).toBeGreaterThanOrEqual(1);

    const evaluation = await request(app)
      .post('/api/internal/harness/reports')
      .send({
        id: `rpt-mi009-eval-${Date.now()}`,
        sessionId: evalSessionId,
        type: 'evaluation',
        payload: { summary: 'noop' },
        recommendation: 'approve',
        featureListId: flId,
      });
    expect(evaluation.status).toBe(404);
  });
});
