/**
 * Regression: Unified Task Layer S1 Task 2.5 — cross-source merge invariants.
 *
 * Beyond the aggregation tests in unified-task-service.test.ts, this file
 * pins down the contract that consumers (REST, MCP, future UI) depend on:
 *
 *   1. Every UnifiedTask field is populated with the documented type.
 *   2. Sort order is stable: updated_at DESC, id ASC tiebreak.
 *   3. The same row from a given source always carries identical `raw_ref`.
 *   4. since= filter drops rows older than the threshold uniformly across sources.
 *   5. limit / offset paginate without losing rows.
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

describe('unified-task-service cross-source invariants (S1 Task 2.5)', () => {
  const TAG = 'phase2-' + Date.now();
  const PROJECT = '/tmp/phase2-' + Date.now();
  const SESSION = 'test-session-1';
  const FL_ID = `fl-${TAG}`;
  const FI_OLD = `fi-old-${TAG}`;
  const FI_NEW = `fi-new-${TAG}`;
  const JOB_ID = `job-${TAG}`;
  const JR_ID = `jr-${TAG}`;

  beforeAll(() => {
    db.prepare(
      `INSERT INTO feature_lists (id, session_id, project_path, name) VALUES (?, ?, ?, ?)`
    ).run(FL_ID, SESSION, PROJECT, `phase2 ${TAG}`);
    // FI_OLD: timestamp 24h ago
    db.prepare(
      `INSERT INTO feature_items (id, feature_list_id, seq, name, status, created_at, updated_at)
       VALUES (?, ?, 0, ?, 'completed', datetime('now', '-1 day'), datetime('now', '-1 day'))`
    ).run(FI_OLD, FL_ID, `old feat ${TAG}`);
    // FI_NEW: now
    db.prepare(
      `INSERT INTO feature_items (id, feature_list_id, seq, name, status, created_at, updated_at)
       VALUES (?, ?, 1, ?, 'in_progress', datetime('now'), datetime('now'))`
    ).run(FI_NEW, FL_ID, `new feat ${TAG}`);
    sessionTasksDb.upsertFrame({
      session_id: SESSION,
      project_path: PROJECT,
      frame_id: `frame-${TAG}`,
      items: [
        { ordinal: 0, content: `phase2 todo A ${TAG}`, status: 'pending' },
        { ordinal: 1, content: `phase2 todo B ${TAG}`, status: 'in_progress' },
      ],
    });
    db.prepare(
      `INSERT INTO scheduled_jobs
         (id, name, project_path, prompt, schedule_type, cron_expr, next_fire_time)
       VALUES (?, ?, ?, ?, 'cron', '* * * * *', datetime('now', '+1 hour'))`
    ).run(JOB_ID, `phase2 job ${TAG}`, PROJECT, `prompt ${TAG}`);
    db.prepare(
      `INSERT INTO job_runs (id, job_id, fired_at, status, session_id, created_at)
       VALUES (?, ?, datetime('now'), 'completed', ?, datetime('now'))`
    ).run(JR_ID, JOB_ID, SESSION);
  });

  afterAll(() => {
    db.prepare('DELETE FROM job_runs WHERE id = ?').run(JR_ID);
    db.prepare('DELETE FROM scheduled_jobs WHERE id = ?').run(JOB_ID);
    db.prepare('DELETE FROM session_tasks WHERE session_id = ? AND project_path = ?').run(
      SESSION,
      PROJECT
    );
    db.prepare('DELETE FROM feature_items WHERE id IN (?, ?)').run(FI_OLD, FI_NEW);
    db.prepare('DELETE FROM feature_lists WHERE id = ?').run(FL_ID);
  });

  it('returns rows from all three sources for a session that touches all three', async () => {
    const rows = (await unifiedTaskService.getBySession(SESSION)).filter(
      (r) => r.project_path === PROJECT
    );
    const origins = new Set(rows.map((r) => r.origin));
    expect(origins).toEqual(new Set(['pge', 'session', 'scheduled']));
  });

  it('every UnifiedTask field is populated and typed correctly', async () => {
    const rows = (await unifiedTaskService.listAll({ project_path: PROJECT })).filter(
      (r) => [FI_OLD, FI_NEW, JR_ID].includes(r.id) || r.content.endsWith(TAG)
    );
    expect(rows.length).toBeGreaterThanOrEqual(5); // 2 pge + 2 session + 1 scheduled
    for (const r of rows) {
      expect(typeof r.id).toBe('string');
      expect(r.id.length).toBeGreaterThan(0);
      expect(['pge', 'session', 'scheduled']).toContain(r.origin);
      expect(typeof r.project_path).toBe('string');
      expect(typeof r.content).toBe('string');
      expect(['pending', 'in_progress', 'completed', 'abandoned', 'failed']).toContain(r.status);
      expect(['feature_items', 'session_tasks', 'job_runs']).toContain(r.source_table);
      expect(typeof r.created_at).toBe('number');
      expect(typeof r.updated_at).toBe('number');
      expect(Number.isFinite(r.created_at)).toBe(true);
      expect(Number.isFinite(r.updated_at)).toBe(true);
      expect(r.raw_ref.pk).toBe(r.id);
      expect(r.raw_ref.table).toBe(r.source_table);
    }
  });

  it('sort order is stable: updated_at DESC with id ASC tiebreak', async () => {
    const a = (await unifiedTaskService.listAll({ project_path: PROJECT })).map((r) => r.id);
    const b = (await unifiedTaskService.listAll({ project_path: PROJECT })).map((r) => r.id);
    expect(a).toEqual(b);

    const rows = await unifiedTaskService.listAll({ project_path: PROJECT });
    for (let i = 1; i < rows.length; i++) {
      const prev = rows[i - 1];
      const cur = rows[i];
      expect(prev.updated_at).toBeGreaterThanOrEqual(cur.updated_at);
      if (prev.updated_at === cur.updated_at) {
        expect(prev.id <= cur.id).toBe(true);
      }
    }
  });

  it('since= drops rows older than threshold across all sources', async () => {
    // Threshold = 12h ago — FI_OLD (created 24h ago) should be excluded;
    // FI_NEW, session tasks, and job_run (all now) should be included.
    const threshold = Date.now() - 12 * 60 * 60 * 1000;
    const rows = await unifiedTaskService.listAll({
      project_path: PROJECT,
      since: threshold,
    });
    const ids = new Set(rows.map((r) => r.id));
    expect(ids.has(FI_OLD)).toBe(false);
    expect(ids.has(FI_NEW)).toBe(true);
    expect(ids.has(JR_ID)).toBe(true);
    expect(rows.every((r) => r.updated_at >= threshold)).toBe(true);
  });

  it('limit + offset paginates without losing rows', async () => {
    const all = await unifiedTaskService.listAll({ project_path: PROJECT });
    const page1 = await unifiedTaskService.listAll({
      project_path: PROJECT,
      limit: 2,
      offset: 0,
    });
    const page2 = await unifiedTaskService.listAll({
      project_path: PROJECT,
      limit: 2,
      offset: 2,
    });
    expect(page1.length).toBe(2);
    expect(page2.length).toBeGreaterThan(0);
    const paged = [...page1, ...page2].map((r) => r.id);
    expect(paged).toEqual(all.slice(0, paged.length).map((r) => r.id));
  });
});
