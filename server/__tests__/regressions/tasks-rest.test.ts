/**
 * Regression: Unified Task Layer S1 — REST endpoint GET /api/tasks (Task 2.3).
 *
 * Verifies the HTTP wrapper around unifiedTaskService:
 *   - Requires auth (401 without token)
 *   - Returns { tasks: UnifiedTask[] } for authenticated requests
 *   - Honors project_path / status / session_id query params
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

const TEST_UTILS = (globalThis as { testUtils?: { TEST_CONFIG: { BASE_URL: string } } }).testUtils;
if (!TEST_UTILS) throw new Error('testUtils not available — test server not started');
const BASE_URL = TEST_UTILS.TEST_CONFIG.BASE_URL;

const { db } = await import('@server/database/connection');
const { sessionTasksDb } = await import('@server/database/session-tasks');

describe('GET /api/tasks (S1 Task 2.3)', () => {
  const TAG = 'rest-' + Date.now();
  const PROJECT = '/tmp/rest-' + Date.now();
  const SESSION = 'test-session-1';
  const FL_ID = `fl-${TAG}`;
  const FI_ID = `fi-${TAG}`;
  let token: string;

  beforeAll(async () => {
    token = await (
      globalThis as unknown as { testUtils: { getAuthToken: () => Promise<string> } }
    ).testUtils.getAuthToken();
    db.prepare(
      `INSERT INTO feature_lists (id, session_id, project_path, name) VALUES (?, ?, ?, ?)`
    ).run(FL_ID, SESSION, PROJECT, `rest ${TAG}`);
    db.prepare(
      `INSERT INTO feature_items (id, feature_list_id, seq, name, status, created_at, updated_at)
       VALUES (?, ?, 0, ?, 'in_progress', datetime('now'), datetime('now'))`
    ).run(FI_ID, FL_ID, `feat ${TAG}`);
    sessionTasksDb.upsertFrame({
      session_id: SESSION,
      project_path: PROJECT,
      frame_id: `frame-${TAG}`,
      items: [{ ordinal: 0, content: `todo ${TAG}`, status: 'pending' }],
    });
  });

  afterAll(() => {
    db.prepare('DELETE FROM session_tasks WHERE session_id = ? AND project_path = ?').run(
      SESSION,
      PROJECT
    );
    db.prepare('DELETE FROM feature_items WHERE id = ?').run(FI_ID);
    db.prepare('DELETE FROM feature_lists WHERE id = ?').run(FL_ID);
  });

  it('returns 401 without token', async () => {
    const res = await request(BASE_URL).get('/api/tasks');
    expect(res.status).toBe(401);
  });

  it('returns { tasks: [...] } shape with auth', async () => {
    const res = await request(BASE_URL)
      .get('/api/tasks')
      .query({ project_path: PROJECT })
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.tasks)).toBe(true);
    const origins = new Set((res.body.tasks as Array<{ origin: string }>).map((t) => t.origin));
    expect(origins.has('pge')).toBe(true);
    expect(origins.has('session')).toBe(true);
  });

  it('filters by session_id', async () => {
    const res = await request(BASE_URL)
      .get('/api/tasks')
      .query({ session_id: SESSION, project_path: PROJECT })
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.tasks.length).toBeGreaterThan(0);
    expect(
      (res.body.tasks as Array<{ session_id: string | null }>).every(
        (t) => t.session_id === SESSION
      )
    ).toBe(true);
  });

  it('filters by status', async () => {
    const res = await request(BASE_URL)
      .get('/api/tasks')
      .query({ project_path: PROJECT, status: 'in_progress' })
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.tasks.length).toBeGreaterThan(0);
    expect(
      (res.body.tasks as Array<{ status: string }>).every((t) => t.status === 'in_progress')
    ).toBe(true);
  });
});
