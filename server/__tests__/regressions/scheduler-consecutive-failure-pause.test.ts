const { db } = await import('@server/database/connection');
const { createJob, createJobRun, updateJobRun, setJobStatus, countConsecutiveFailures } =
  await import('@server/database/scheduler');

describe('countConsecutiveFailures', () => {
  beforeEach(() => {
    db.exec('DELETE FROM scheduled_jobs');
  });

  function mkJob() {
    return createJob({
      name: 'fc-test',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
  }

  function addRun(jobId: string, status: 'failed' | 'completed' | 'skipped') {
    const runId = createJobRun(jobId, 'running');
    updateJobRun(runId, status, undefined, status === 'failed' ? 'boom' : undefined);
  }

  it('returns 0 when there are no runs', () => {
    const job = mkJob();
    expect(countConsecutiveFailures(job.id)).toBe(0);
  });

  it('counts trailing failures only', () => {
    const job = mkJob();
    addRun(job.id, 'failed');
    addRun(job.id, 'failed');
    expect(countConsecutiveFailures(job.id)).toBe(2);
  });

  it('any completed run resets the counter', () => {
    const job = mkJob();
    addRun(job.id, 'failed');
    addRun(job.id, 'completed');
    addRun(job.id, 'failed');
    expect(countConsecutiveFailures(job.id)).toBe(1);
  });

  it('skipped runs are neutral (do not count, do not reset)', () => {
    const job = mkJob();
    addRun(job.id, 'failed');
    addRun(job.id, 'skipped');
    addRun(job.id, 'failed');
    expect(countConsecutiveFailures(job.id)).toBe(2);
  });

  it('only counts failures after last_resumed_at', async () => {
    const job = mkJob();
    addRun(job.id, 'failed');
    addRun(job.id, 'failed');
    addRun(job.id, 'failed');
    setJobStatus(job.id, 'paused', 'consecutive_failures');
    await new Promise((r) => setTimeout(r, 1100));
    setJobStatus(job.id, 'active'); // bumps last_resumed_at
    expect(countConsecutiveFailures(job.id)).toBe(0);

    addRun(job.id, 'failed');
    expect(countConsecutiveFailures(job.id)).toBe(1);
  });
});

export {};
