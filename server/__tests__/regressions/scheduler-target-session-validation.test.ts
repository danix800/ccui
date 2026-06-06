const { db } = await import('@server/database/connection');
const { createJob } = await import('@server/database/scheduler');

describe('createJob target_session validation', () => {
  const PROJECT = '/tmp/scheduler-validation-test';
  const APP_SESSION = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const OTHER_PROJECT = '/tmp/scheduler-validation-other';

  beforeEach(() => {
    db.prepare('DELETE FROM scheduled_jobs WHERE project_path IN (?, ?)').run(
      PROJECT,
      OTHER_PROJECT
    );
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION);
    // Seed app_sessions: real provider columns — only app_session_id + project_path matter for validation
    db.prepare(
      `INSERT INTO app_sessions (app_session_id, project_path, provider, status)
       VALUES (?, ?, 'claude', 'active')`
    ).run(APP_SESSION, PROJECT);
  });

  it('rejects target_session mode without target_session_id', () => {
    expect(() =>
      createJob({
        name: 't',
        project_path: PROJECT,
        prompt: 'p',
        schedule_type: 'cron',
        cron_expr: '0 * * * *',
        execution_mode: 'target_session',
      })
    ).toThrow(/target_session_id is required/);
  });

  it('rejects target_session_id that does not exist', () => {
    expect(() =>
      createJob({
        name: 't',
        project_path: PROJECT,
        prompt: 'p',
        schedule_type: 'cron',
        cron_expr: '0 * * * *',
        execution_mode: 'target_session',
        target_session_id: 'no-such-id-0000-0000-0000-000000000000',
      })
    ).toThrow(/not found/);
  });

  it('rejects target_session_id that exists in a different project', () => {
    expect(() =>
      createJob({
        name: 't',
        project_path: OTHER_PROJECT,
        prompt: 'p',
        schedule_type: 'cron',
        cron_expr: '0 * * * *',
        execution_mode: 'target_session',
        target_session_id: APP_SESSION,
      })
    ).toThrow(/not found/);
  });

  it('accepts a valid target_session_id in the same project', () => {
    const job = createJob({
      name: 't',
      project_path: PROJECT,
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'target_session',
      target_session_id: APP_SESSION,
    });
    expect(job.id).toBeDefined();
    expect(job.execution_mode).toBe('target_session');
  });

  it('does NOT validate target_session_id for sticky_session mode', () => {
    // sticky_session may have a NULL or non-existent initial id — both OK
    const job = createJob({
      name: 't',
      project_path: PROJECT,
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'sticky_session',
      target_session_id: 'fake-but-thats-ok',
    });
    expect(job.id).toBeDefined();
  });

  it('does NOT validate for new_session mode', () => {
    const job = createJob({
      name: 't',
      project_path: PROJECT,
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'new_session',
    });
    expect(job.id).toBeDefined();
  });
});

describe('updateJob target_session validation', () => {
  const PROJECT = '/tmp/scheduler-validation-test';
  const APP_SESSION = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const APP_SESSION_2 = 'ffffffff-bbbb-cccc-dddd-eeeeeeeeeeee';

  beforeEach(() => {
    db.prepare('DELETE FROM scheduled_jobs WHERE project_path = ?').run(PROJECT);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id IN (?, ?)').run(
      APP_SESSION,
      APP_SESSION_2
    );
    db.prepare(
      `INSERT INTO app_sessions (app_session_id, project_path, provider, status)
       VALUES (?, ?, 'claude', 'active'), (?, ?, 'claude', 'active')`
    ).run(APP_SESSION, PROJECT, APP_SESSION_2, PROJECT);
  });

  it('rejects update that changes target_session_id to an invalid id', async () => {
    const { updateJob } = await import('@server/database/scheduler');
    const job = createJob({
      name: 't',
      project_path: PROJECT,
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'target_session',
      target_session_id: APP_SESSION,
    });
    expect(() => updateJob(job.id, { target_session_id: 'no-such-id' })).toThrow(/not found/);
  });

  it('rejects switching execution_mode to target_session without valid id', async () => {
    const { updateJob } = await import('@server/database/scheduler');
    const job = createJob({
      name: 't',
      project_path: PROJECT,
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'new_session',
    });
    expect(() =>
      updateJob(job.id, { execution_mode: 'target_session', target_session_id: 'bogus' })
    ).toThrow(/not found/);
  });

  it('accepts update that points to another valid session', async () => {
    const { updateJob } = await import('@server/database/scheduler');
    const job = createJob({
      name: 't',
      project_path: PROJECT,
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'target_session',
      target_session_id: APP_SESSION,
    });
    const updated = updateJob(job.id, { target_session_id: APP_SESSION_2 });
    expect(updated!.target_session_id).toBe(APP_SESSION_2);
  });

  it('does NOT revalidate if neither execution_mode nor target_session_id changes', async () => {
    const { updateJob } = await import('@server/database/scheduler');
    const job = createJob({
      name: 't',
      project_path: PROJECT,
      prompt: 'p',
      schedule_type: 'cron',
      cron_expr: '0 * * * *',
      execution_mode: 'target_session',
      target_session_id: APP_SESSION,
    });
    // Even if we later delete the session, updating other fields should still work
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION);
    const updated = updateJob(job.id, { name: 'new-name' });
    expect(updated!.name).toBe('new-name');
  });
});

export {};
