import { db } from '@server/database/connection';

// App session record interface (DB row)
export interface DbAppSessionRow {
  app_session_id: string;
  project_path: string;
  provider: string;
  provider_session_id?: string | null;
  title?: string | null;
  summary?: string | null;
  status?: string | null;
  message_count: number;
  last_activity: string;
  created_at: string;
  updated_at: string;
}

interface AppSessionSaveOptions {
  provider?: string;
  providerSessionId?: string | null;
  title?: string | null;
  summary?: string | null;
  status?: string | null;
  messageCount?: number | null;
  lastActivity?: string | null;
}

interface RunResult {
  changes: number;
}

const appSessionDb = {
  createAppSession: (
    appSessionId: string,
    projectPath: string,
    options: AppSessionSaveOptions = {}
  ): DbAppSessionRow => {
    const {
      provider = 'claude',
      providerSessionId = null,
      title = null,
      summary = null,
      status = null,
      messageCount = 0,
      lastActivity = null,
    } = options;

    const stmt = db.prepare(`
      INSERT INTO app_sessions (
        app_session_id,
        project_path,
        provider,
        provider_session_id,
        title,
        summary,
        status,
        message_count,
        last_activity
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))
      ON CONFLICT(app_session_id) DO UPDATE SET
        provider = COALESCE(excluded.provider, app_sessions.provider),
        provider_session_id = COALESCE(excluded.provider_session_id, app_sessions.provider_session_id),
        title = COALESCE(excluded.title, app_sessions.title),
        summary = COALESCE(excluded.summary, app_sessions.summary),
        status = COALESCE(excluded.status, app_sessions.status),
        message_count = COALESCE(excluded.message_count, app_sessions.message_count),
        last_activity = COALESCE(excluded.last_activity, app_sessions.last_activity),
        updated_at = CURRENT_TIMESTAMP
    `);

    stmt.run(
      appSessionId,
      projectPath,
      provider,
      providerSessionId,
      title,
      summary,
      status,
      messageCount,
      lastActivity
    );

    return appSessionDb.getAppSession(appSessionId) as DbAppSessionRow;
  },

  updateAppSession: (appSessionId: string, options: AppSessionSaveOptions = {}): boolean => {
    const { provider, providerSessionId, title, summary, status, messageCount, lastActivity } =
      options;

    const stmt = db.prepare(`
      UPDATE app_sessions
      SET
        provider = COALESCE(?, provider),
        provider_session_id = COALESCE(?, provider_session_id),
        title = COALESCE(?, title),
        summary = COALESCE(?, summary),
        status = COALESCE(?, status),
        message_count = COALESCE(?, message_count),
        last_activity = COALESCE(?, last_activity),
        updated_at = CURRENT_TIMESTAMP
      WHERE app_session_id = ?
    `);

    const result = stmt.run(
      provider ?? null,
      providerSessionId ?? null,
      title ?? null,
      summary ?? null,
      status ?? null,
      messageCount ?? null,
      lastActivity ?? null,
      appSessionId
    ) as RunResult;

    return result.changes > 0;
  },

  getAppSession: (appSessionId: string): DbAppSessionRow | null => {
    const row = db
      .prepare('SELECT * FROM app_sessions WHERE app_session_id = ?')
      .get(appSessionId) as DbAppSessionRow | undefined;
    return row ?? null;
  },

  getAppSessionByProviderSession: (providerSessionId: string): DbAppSessionRow | null => {
    const row = db
      .prepare('SELECT * FROM app_sessions WHERE provider_session_id = ?')
      .get(providerSessionId) as DbAppSessionRow | undefined;
    return row ?? null;
  },

  getAppSessionsByProject: (projectPath: string): DbAppSessionRow[] => {
    return db
      .prepare('SELECT * FROM app_sessions WHERE project_path = ?')
      .all(projectPath) as DbAppSessionRow[];
  },

  deleteAppSession: (appSessionId: string): boolean => {
    const stmt = db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?');
    const result = stmt.run(appSessionId) as RunResult;
    return result.changes > 0;
  },
};

export { appSessionDb };
