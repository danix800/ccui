export {};

import request from 'supertest';

const { db } = await import('@server/database/connection');
const { createJob, setJobStatus, getJob } = await import('@server/database/scheduler');

const TEST_CONFIG = (globalThis as { testUtils: { TEST_CONFIG: { BASE_URL: string } } }).testUtils
  .TEST_CONFIG;

describe('setJobStatus with paused_reason and last_resumed_at', () => {
  beforeEach(() => {
    db.exec('DELETE FROM scheduled_jobs');
  });

  it('requires reason when transitioning to paused', () => {
    const job = createJob({
      name: 'test',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    expect(() => setJobStatus(job.id, 'paused')).toThrow(/reason/i);
  });

  it('rejects reason when transitioning to active or completed', () => {
    const job = createJob({
      name: 'test',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    expect(() => setJobStatus(job.id, 'active', 'manual')).toThrow(/reason.*must be null/i);
  });

  it('updates last_resumed_at when transitioning to active', async () => {
    const job = createJob({
      name: 'test',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    setJobStatus(job.id, 'paused', 'manual');
    const before = getJob(job.id)!.last_resumed_at;
    await new Promise((r) => setTimeout(r, 1100)); // datetime('now') has 1s resolution
    setJobStatus(job.id, 'active');
    const after = getJob(job.id)!.last_resumed_at;
    expect(after > before).toBe(true);
  });

  it('persists paused_reason on paused transition', () => {
    const job = createJob({
      name: 'test',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    setJobStatus(job.id, 'paused', 'consecutive_failures');
    expect(getJob(job.id)!.paused_reason).toBe('consecutive_failures');
  });

  it('clears paused_reason on transition out of paused', () => {
    const job = createJob({
      name: 'test',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    setJobStatus(job.id, 'paused', 'manual');
    setJobStatus(job.id, 'active');
    expect(getJob(job.id)!.paused_reason).toBeNull();
  });
});

describe('pause/resume routes set paused_reason correctly', () => {
  beforeEach(() => {
    db.exec('DELETE FROM scheduled_jobs');
  });

  it('manual pause sets paused_reason="manual"', async () => {
    const job = createJob({
      name: 'route-test',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    await request(TEST_CONFIG.BASE_URL)
      .post(`/api/internal/scheduler/jobs/${job.id}/pause`)
      .expect(200);
    expect(getJob(job.id)!.paused_reason).toBe('manual');
  });

  it('resume clears paused_reason', async () => {
    const job = createJob({
      name: 'route-test-2',
      project_path: '/tmp/x',
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
    });
    setJobStatus(job.id, 'paused', 'consecutive_failures');
    await request(TEST_CONFIG.BASE_URL)
      .post(`/api/internal/scheduler/jobs/${job.id}/resume`)
      .expect(200);
    const j = getJob(job.id)!;
    expect(j.status).toBe('active');
    expect(j.paused_reason).toBeNull();
  });
});
