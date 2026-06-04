import { db } from '@server/database/connection';
import { getBranch } from '@server/utils/git-branch-cache';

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
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  total_tokens: number;
  cost_usd: number;
  model?: string | null;
  last_activity: string;
  created_at: string;
  updated_at: string;
  /** Most recent user message (truncated to 120 chars); only present on searchSessions rows. */
  last_user_message?: string | null;
  /** Current git branch for project_path; only present on searchSessions rows. */
  branch?: string | null;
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

  /**
   * Update token usage for a session (cumulative snapshot — overwrites).
   */
  updateTokenUsage: (
    appSessionId: string,
    usage: {
      inputTokens: number;
      outputTokens: number;
      cacheReadTokens: number;
      cacheCreationTokens: number;
      totalTokens: number;
      costUsd: number;
      model?: string;
    }
  ): boolean => {
    const stmt = db.prepare(`
      UPDATE app_sessions
      SET
        input_tokens = ?,
        output_tokens = ?,
        cache_read_tokens = ?,
        cache_creation_tokens = ?,
        total_tokens = ?,
        cost_usd = ?,
        model = COALESCE(?, model),
        updated_at = CURRENT_TIMESTAMP
      WHERE app_session_id = ?
    `);

    const result = stmt.run(
      usage.inputTokens,
      usage.outputTokens,
      usage.cacheReadTokens,
      usage.cacheCreationTokens,
      usage.totalTokens,
      usage.costUsd,
      usage.model ?? null,
      appSessionId
    ) as RunResult;

    return result.changes > 0;
  },

  /**
   * Get aggregated token usage summary, optionally filtered by project.
   */
  getTokenUsageSummary: (
    projectPath?: string
  ): {
    totalInputTokens: number;
    totalOutputTokens: number;
    totalCacheReadTokens: number;
    totalCacheCreationTokens: number;
    totalTokens: number;
    totalCostUsd: number;
    sessionCount: number;
  } => {
    const whereClause = projectPath ? 'WHERE project_path = ?' : '';
    const params = projectPath ? [projectPath] : [];

    const row = db
      .prepare(
        `
      SELECT
        COALESCE(SUM(input_tokens), 0) AS totalInputTokens,
        COALESCE(SUM(output_tokens), 0) AS totalOutputTokens,
        COALESCE(SUM(cache_read_tokens), 0) AS totalCacheReadTokens,
        COALESCE(SUM(cache_creation_tokens), 0) AS totalCacheCreationTokens,
        COALESCE(SUM(total_tokens), 0) AS totalTokens,
        COALESCE(SUM(cost_usd), 0) AS totalCostUsd,
        COUNT(*) AS sessionCount
      FROM app_sessions ${whereClause}
    `
      )
      .get(...params) as {
      totalInputTokens: number;
      totalOutputTokens: number;
      totalCacheReadTokens: number;
      totalCacheCreationTokens: number;
      totalTokens: number;
      totalCostUsd: number;
      sessionCount: number;
    };

    return row;
  },

  /**
   * Get token usage grouped by model, optionally filtered by project.
   */
  getTokenUsageByModel: (
    projectPath?: string
  ): { model: string | null; tokens: number; costUsd: number; sessions: number }[] => {
    const whereClause = projectPath ? 'WHERE project_path = ?' : '';
    const params = projectPath ? [projectPath] : [];

    return db
      .prepare(
        `
      SELECT
        model,
        COALESCE(SUM(total_tokens), 0) AS tokens,
        COALESCE(SUM(cost_usd), 0) AS costUsd,
        COUNT(*) AS sessions
      FROM app_sessions ${whereClause}
      GROUP BY model ORDER BY costUsd DESC
    `
      )
      .all(...params) as {
      model: string | null;
      tokens: number;
      costUsd: number;
      sessions: number;
    }[];
  },

  /**
   * Get token usage grouped by project (for cross-project summary).
   */
  getTokenUsageByProject: (): {
    projectPath: string;
    projectName: string;
    totalTokens: number;
    totalCostUsd: number;
    sessionCount: number;
  }[] => {
    const rows = db
      .prepare(
        `
      SELECT
        project_path AS projectPath,
        COALESCE(SUM(total_tokens), 0) AS totalTokens,
        COALESCE(SUM(cost_usd), 0) AS totalCostUsd,
        COUNT(*) AS sessionCount
      FROM app_sessions
      GROUP BY project_path ORDER BY totalCostUsd DESC
    `
      )
      .all() as {
      projectPath: string;
      totalTokens: number;
      totalCostUsd: number;
      sessionCount: number;
    }[];

    return rows.map((row) => ({
      ...row,
      projectName: row.projectPath.split('/').pop() || row.projectPath,
    }));
  },

  deleteAppSession: (appSessionId: string): boolean => {
    const stmt = db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?');
    const result = stmt.run(appSessionId) as RunResult;
    return result.changes > 0;
  },

  /**
   * Search sessions across all projects.
   * Empty query returns the most recently active sessions.
   * When preferProjectPath is set, same-project sessions sort first.
   *
   * Match sources (OR'd together when `query` is non-empty):
   *   - summary / title / app_session_id (LIKE %q%)
   *   - project_path (LIKE %q% — matches the trailing project name segment too)
   *   - any user message body in message_index for this session's provider_session_id
   *     (EXISTS on FULL content, NOT the 120-char preview)
   *   - current git branch for project_path via getBranch() — resolved in JS,
   *     then pushed down as `project_path IN (...)`
   *
   * Each row is augmented with:
   *   - last_user_message: most recent user message (truncated to 120 chars),
   *                       null when the session has no indexed user messages.
   *   - branch:            current git branch for project_path via getBranch(),
   *                       null when path is not a git repo / git is unavailable.
   */
  searchSessions: (
    query: string,
    options: { excludeIds?: string[]; limit?: number; preferProjectPath?: string } = {}
  ): DbAppSessionRow[] => {
    const { excludeIds = [], limit = 20, preferProjectPath } = options;

    const excludePlaceholders = excludeIds.length
      ? `AND s.app_session_id NOT IN (${excludeIds.map(() => '?').join(',')})`
      : '';

    // Resolve branch matches up front. getBranch() is cached (10s TTL) so the
    // per-keystroke cost is one Map lookup per distinct project path.
    let matchedBranchPaths: string[] = [];
    if (query) {
      const distinctPaths = db.prepare('SELECT DISTINCT project_path FROM app_sessions').all() as {
        project_path: string;
      }[];
      matchedBranchPaths = distinctPaths
        .filter((r) => {
          const branch = getBranch(r.project_path);
          return branch?.includes(query);
        })
        .map((r) => r.project_path);
    }

    let searchClause: string;
    if (query) {
      const branchInClause = matchedBranchPaths.length
        ? `OR s.project_path IN (${matchedBranchPaths.map(() => '?').join(',')})`
        : '';
      searchClause = `WHERE (
          s.summary LIKE ?
          OR s.title LIKE ?
          OR s.app_session_id LIKE ?
          OR s.project_path LIKE ?
          OR EXISTS (
            SELECT 1 FROM message_index mi
            WHERE mi.session_id = s.provider_session_id
              AND mi.role = 'user'
              AND mi.content LIKE ?
          )
          ${branchInClause}
        ) ${excludePlaceholders}`;
    } else {
      searchClause = `WHERE 1=1 ${excludePlaceholders}`;
    }

    // Same-project sessions first, then by recency
    const orderClause = preferProjectPath
      ? 'ORDER BY (CASE WHEN s.project_path = ? THEN 0 ELSE 1 END), s.last_activity DESC'
      : 'ORDER BY s.last_activity DESC';

    const params: unknown[] = [];
    if (query) {
      const pattern = `%${query}%`;
      // summary, title, app_session_id, project_path, message content
      params.push(pattern, pattern, pattern, pattern, pattern);
      params.push(...matchedBranchPaths);
    }
    params.push(...excludeIds);
    if (preferProjectPath) params.push(preferProjectPath);
    params.push(limit);

    // LATERAL-style subquery: pick the most recent user message per session
    // from message_index, joined via provider_session_id. Truncated to 120 chars
    // server-side so the picker payload stays small.
    const sql = `
      SELECT
        s.*,
        (
          SELECT substr(mi.content, 1, 120)
          FROM message_index mi
          WHERE mi.session_id = s.provider_session_id
            AND mi.role = 'user'
          ORDER BY mi.created_at DESC, mi.id DESC
          LIMIT 1
        ) AS last_user_message
      FROM app_sessions s
      ${searchClause}
      ${orderClause}
      LIMIT ?
    `;

    const rows = db.prepare(sql).all(...params) as DbAppSessionRow[];

    return rows.map((row) => ({
      ...row,
      last_user_message: row.last_user_message ?? null,
      branch: getBranch(row.project_path),
    }));
  },
};

export { appSessionDb };
