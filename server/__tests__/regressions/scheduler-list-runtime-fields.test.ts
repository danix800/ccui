const { db } = await import('@server/database/connection');
const { createJob, createJobRun, updateJobRun, listJobs, getJob } =
  await import('@server/database/scheduler');

describe('listJobs/getJob runtime fields', () => {
  beforeEach(() => {
    db.exec('DELETE FROM scheduled_jobs');
  });

  it('returns last_run_status=null when no runs exist', () => {
    const job = createJob({
      name: 'r',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    const fetched = getJob(job.id)!;
    expect(fetched.last_run_status).toBeNull();
    expect(fetched.last_run_at).toBeNull();
    expect(fetched.last_run_error).toBeNull();

    const list = listJobs('/tmp/x');
    expect(list[0].last_run_status).toBeNull();
  });

  it('returns the most-recent run fields', () => {
    const job = createJob({
      name: 'r',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    const r1 = createJobRun(job.id, 'running');
    updateJobRun(r1, 'completed', 'sess-1');
    const r2 = createJobRun(job.id, 'running');
    updateJobRun(r2, 'failed', undefined, 'kaboom');

    const fetched = getJob(job.id)!;
    expect(fetched.last_run_status).toBe('failed');
    expect(fetched.last_run_error).toBe('kaboom');
    expect(fetched.last_run_at).not.toBeNull();
  });
});

export {};
