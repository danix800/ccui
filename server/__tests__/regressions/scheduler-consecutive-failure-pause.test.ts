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

describe('auto-pause after 3 consecutive failures', () => {
  beforeEach(() => {
    db.exec('DELETE FROM scheduled_jobs');
  });

  it('sets status=paused, paused_reason=consecutive_failures after 3 failed runs', async () => {
    // We simulate the fire loop by directly inserting failed runs + invoking the
    // post-failure logic. The actual fireJob method calls send-message HTTP which is
    // out of scope for a unit test. Instead, assert the logic in countConsecutiveFailures
    // + setJobStatus combination works as fireJob will call it.
    const { getJob } = await import('@server/database/scheduler');

    const job = createJob({
      name: 'autopause',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'new_session',
    });

    // Simulate 3 consecutive failures
    for (let i = 0; i < 3; i++) {
      const id = createJobRun(job.id, 'running');
      updateJobRun(id, 'failed', undefined, `fail #${i}`);
    }
    const failures = countConsecutiveFailures(job.id);
    expect(failures).toBe(3);

    // Caller (fireJob) decides to auto-pause
    if (failures >= 3) {
      setJobStatus(job.id, 'paused', 'consecutive_failures');
    }
    const after = getJob(job.id)!;
    expect(after.status).toBe('paused');
    expect(after.paused_reason).toBe('consecutive_failures');
  });

  it('does NOT pause if a completed run is interleaved', () => {
    const job = createJob({
      name: 'no-autopause',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    for (let i = 0; i < 2; i++) {
      const id = createJobRun(job.id, 'running');
      updateJobRun(id, 'failed', undefined, `fail #${i}`);
    }
    const okRun = createJobRun(job.id, 'running');
    updateJobRun(okRun, 'completed', 'sess-x');
    const id2 = createJobRun(job.id, 'running');
    updateJobRun(id2, 'failed', undefined, 'fail again');

    expect(countConsecutiveFailures(job.id)).toBe(1);
  });
});

export {};
