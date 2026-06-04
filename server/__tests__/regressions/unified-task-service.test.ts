/**
 * Regression: Unified Task Layer S1 — unified-task-service skeleton.
 *
 * unifiedTaskService.listAll / getBySession / getByFeatureList return UnifiedTask
 * rows merged across feature_items, session_tasks, and scheduler.job_runs.
 *
 * This file covers the skeleton (Task 2.1): empty-DB and unknown-id behaviors.
 * Task 2.2 adds the three-source aggregation tests below.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

const { unifiedTaskService } = await import('@server/services/unified-task-service');
const { db } = await import('@server/database/connection');
const { sessionTasksDb } = await import('@server/database/session-tasks');

describe('unified-task-service skeleton (S1)', () => {
  it('listAll returns array (may be empty) for empty filters', async () => {
    const rows = await unifiedTaskService.listAll({});
    expect(Array.isArray(rows)).toBe(true);
  });

  it('getBySession returns empty array for unknown session', async () => {
    const rows = await unifiedTaskService.getBySession('does-not-exist-' + Date.now());
    expect(rows).toEqual([]);
  });

  it('getByFeatureList returns empty array for unknown feature list', async () => {
    const rows = await unifiedTaskService.getByFeatureList('does-not-exist-fl-' + Date.now());
    expect(rows).toEqual([]);
  });
});

describe('unified-task-service aggregation (S1 Task 2.2)', () => {
  const TAG = 'uts-agg-' + Date.now();
  const SESSION = 'test-session-1'; // seeded in jest.globalSetup
  const PROJECT = '/tmp/uts-agg-' + Date.now();
  const FL_ID = `fl-${TAG}`;
  const FI_ID = `fi-${TAG}`;
  const JOB_ID = `job-${TAG}`;
  const JOB_RUN_ID = `jr-${TAG}`;

  beforeAll(() => {
    // Seed feature_list + feature_item
    db.prepare(
      `INSERT INTO feature_lists (id, session_id, project_path, name)
       VALUES (?, ?, ?, ?)`
    ).run(FL_ID, SESSION, PROJECT, `agg test ${TAG}`);
    db.prepare(
      `INSERT INTO feature_items (id, feature_list_id, seq, name, description, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
    ).run(FI_ID, FL_ID, 0, `feat A ${TAG}`, 'desc', 'in_progress');

    // Seed session_tasks via repo (real Phase 1 path)
    sessionTasksDb.upsertFrame({
      session_id: SESSION,
      project_path: PROJECT,
      frame_id: `frame-${TAG}`,
      items: [
        { ordinal: 0, content: `todo A ${TAG}`, status: 'pending' },
        { ordinal: 1, content: `todo B ${TAG}`, status: 'completed' },
      ],
    });

    // Seed scheduled_jobs + job_runs
    db.prepare(
      `INSERT INTO scheduled_jobs
         (id, name, project_path, prompt, schedule_type, cron_expr, next_fire_time)
       VALUES (?, ?, ?, ?, 'cron', '* * * * *', datetime('now', '+1 hour'))`
    ).run(JOB_ID, `job ${TAG}`, PROJECT, `prompt ${TAG}`);
    db.prepare(
      `INSERT INTO job_runs (id, job_id, fired_at, status, session_id, created_at)
       VALUES (?, ?, datetime('now'), 'running', ?, datetime('now'))`
    ).run(JOB_RUN_ID, JOB_ID, SESSION);
  });

  afterAll(() => {
    db.prepare('DELETE FROM job_runs WHERE id = ?').run(JOB_RUN_ID);
    db.prepare('DELETE FROM scheduled_jobs WHERE id = ?').run(JOB_ID);
    db.prepare('DELETE FROM session_tasks WHERE session_id = ? AND project_path = ?').run(
      SESSION,
      PROJECT
    );
    db.prepare('DELETE FROM feature_items WHERE id = ?').run(FI_ID);
    db.prepare('DELETE FROM feature_lists WHERE id = ?').run(FL_ID);
  });

  it('getBySession returns rows from all three sources merged for the session', async () => {
    const rows = await unifiedTaskService.getBySession(SESSION);
    const tagged = rows.filter((r) => r.project_path === PROJECT);
    const origins = new Set(tagged.map((r) => r.origin));
    expect(origins.has('pge')).toBe(true);
    expect(origins.has('session')).toBe(true);
    expect(origins.has('scheduled')).toBe(true);
  });

  it('maps feature_items status to UnifiedStatus (in_progress identity, unknown → abandoned)', async () => {
    const rows = await unifiedTaskService.getByFeatureList(FL_ID);
    expect(rows).toHaveLength(1);
    expect(rows[0].origin).toBe('pge');
    expect(rows[0].status).toBe('in_progress');
    expect(rows[0].id).toBe(FI_ID);
    expect(rows[0].source_table).toBe('feature_items');
  });

  it('maps job_runs running → in_progress', async () => {
    const rows = await unifiedTaskService.listAll({ project_path: PROJECT });
    const sched = rows.find((r) => r.origin === 'scheduled' && r.id === JOB_RUN_ID);
    expect(sched).toBeDefined();
    expect(sched!.status).toBe('in_progress');
    expect(sched!.source_table).toBe('job_runs');
  });

  it('exposes session_tasks content/status faithfully', async () => {
    const rows = await unifiedTaskService.getBySession(SESSION);
    const todos = rows.filter(
      (r) => r.origin === 'session' && r.content.includes(`todo`) && r.content.endsWith(TAG)
    );
    expect(todos).toHaveLength(2);
    const byContent = new Map(todos.map((t) => [t.content, t]));
    expect(byContent.get(`todo A ${TAG}`)!.status).toBe('pending');
    expect(byContent.get(`todo B ${TAG}`)!.status).toBe('completed');
  });

  it('filters by status across all sources', async () => {
    const rows = await unifiedTaskService.listAll({
      project_path: PROJECT,
      status: 'in_progress',
    });
    // Should include the feature_item (in_progress) + the job_run (running→in_progress).
    // Should NOT include the session todos (pending/completed).
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.every((r) => r.status === 'in_progress')).toBe(true);
    expect(rows.some((r) => r.origin === 'pge')).toBe(true);
    expect(rows.some((r) => r.origin === 'scheduled')).toBe(true);
    expect(rows.some((r) => r.origin === 'session')).toBe(false);
  });
});
