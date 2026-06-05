const { db } = await import('@server/database/connection');
const { createJob } = await import('@server/database/scheduler');

describe('createJob target_session validation', () => {
  const PROJECT = '/tmp/scheduler-validation-test';
  const APP_SESSION = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const OTHER_PROJECT = '/tmp/scheduler-validation-other';

  beforeEach(() => {
    db.exec('DELETE FROM scheduled_jobs');
    db.exec('DELETE FROM app_sessions');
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

export {};
