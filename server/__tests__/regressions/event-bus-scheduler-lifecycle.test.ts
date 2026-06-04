// S3 Event Bus regression — Task 2.2.
//
// Asserts that scheduler DAOs (createJobRun + updateJobRun) emit the
// corresponding `scheduler`-source events with the right event_type.

import { db } from '@server/database/connection';
import { createJob, createJobRun, deleteJob, updateJobRun } from '@server/database/scheduler';

const TEST_PROJECT_PATH = `/tmp/evbus-sched-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

interface EventsRow {
  event_type: string;
  source: string;
  session_id: string | null;
  project_path: string | null;
  source_pk: string | null;
  payload: string | null;
}

function rows(): EventsRow[] {
  return db
    .prepare(
      "SELECT event_type, source, session_id, project_path, source_pk, payload FROM events WHERE source = 'scheduler' AND project_path = ? ORDER BY id ASC"
    )
    .all(TEST_PROJECT_PATH) as EventsRow[];
}

function cleanup(): void {
  db.prepare('DELETE FROM events WHERE project_path = ?').run(TEST_PROJECT_PATH);
  // job_runs cascade with scheduled_jobs; scheduled_jobs scoped by project_path.
  db.prepare('DELETE FROM scheduled_jobs WHERE project_path = ?').run(TEST_PROJECT_PATH);
}

describe('regression: scheduler job_runs → events fan-out', () => {
  let jobId: string;

  beforeAll(() => {
    cleanup();
    const job = createJob({
      name: 'evbus-test-job',
      project_path: TEST_PROJECT_PATH,
      prompt: 'noop',
      schedule_type: 'cron',
      cron_expr: '0 0 * * *',
      execution_mode: 'new_session',
    });
    jobId = job.id;
  });

  afterAll(() => {
    if (jobId) deleteJob(jobId);
    cleanup();
  });

  beforeEach(() => {
    db.prepare('DELETE FROM events WHERE project_path = ?').run(TEST_PROJECT_PATH);
  });

  it('createJobRun(running) emits job_started', () => {
    createJobRun(jobId, 'running');
    const r = rows();
    expect(r).toHaveLength(1);
    expect(r[0].event_type).toBe('job_started');
    expect(r[0].project_path).toBe(TEST_PROJECT_PATH);
    const payload = JSON.parse(r[0].payload ?? '{}') as Record<string, unknown>;
    expect(payload.job_id).toBe(jobId);
    expect(payload.status).toBe('running');
    expect(typeof payload.fired_at).toBe('string');
  });

  it('createJobRun(skipped) emits job_skipped', () => {
    createJobRun(jobId, 'skipped');
    const r = rows();
    expect(r).toHaveLength(1);
    expect(r[0].event_type).toBe('job_skipped');
  });

  it('updateJobRun(completed) emits job_completed with session_id', () => {
    const runId = createJobRun(jobId, 'running');
    db.prepare('DELETE FROM events WHERE project_path = ?').run(TEST_PROJECT_PATH);

    updateJobRun(runId, 'completed', 'app-session-123');
    const r = rows();
    expect(r).toHaveLength(1);
    expect(r[0].event_type).toBe('job_completed');
    expect(r[0].source_pk).toBe(runId);
    expect(r[0].session_id).toBe('app-session-123');
    const payload = JSON.parse(r[0].payload ?? '{}') as Record<string, unknown>;
    expect(payload.status).toBe('completed');
    expect(typeof payload.completed_at).toBe('string');
  });

  it('updateJobRun(failed) emits job_failed with error payload', () => {
    const runId = createJobRun(jobId, 'running');
    db.prepare('DELETE FROM events WHERE project_path = ?').run(TEST_PROJECT_PATH);

    updateJobRun(runId, 'failed', undefined, 'boom');
    const r = rows();
    expect(r).toHaveLength(1);
    expect(r[0].event_type).toBe('job_failed');
    const payload = JSON.parse(r[0].payload ?? '{}') as Record<string, unknown>;
    expect(payload.error).toBe('boom');
  });

  it('updateJobRun(running) does not emit anything (no terminal transition)', () => {
    const runId = createJobRun(jobId, 'running');
    db.prepare('DELETE FROM events WHERE project_path = ?').run(TEST_PROJECT_PATH);

    updateJobRun(runId, 'running');
    expect(rows()).toHaveLength(0);
  });
});
