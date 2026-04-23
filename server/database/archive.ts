import { db, getFtsTokenizer } from '@server/database/connection';

export interface ArchivedSession {
  id: number;
  original_session_id: string;
  project_path: string;
  project_name: string | null;
  branch_name: string | null;
  provider: string;
  title: string | null;
  summary: string | null;
  model: string | null;
  message_count: number;
  created_at: string | null;
  last_activity: string | null;
  archived_at: string;
}

export interface ArchivedMessage {
  id: number;
  session_id: string;
  message_id: string | null;
  role: string | null;
  content: string | null;
  tool_calls: string | null;
  created_at: string | null;
}

export interface ArchiveSearchResult {
  session_id: string;
  message_id: string;
  role: string;
  content: string;
  snippet: string;
  session_title: string | null;
  project_path: string;
  archived_at: string;
}

/**
 * Extract branch name from project path.
 * e.g., "/path/.worktrees/feature-name" → "feature/feature-name"
 */
function extractBranchName(projectPath: string): string | null {
  const worktreeMatch = projectPath.match(/\.worktrees\/([^/]+)/);
  if (worktreeMatch) {
    return `feature/${worktreeMatch[1]}`;
  }
  return null;
}

/**
 * Extract project display name from project path.
 * e.g., "/Users/dingfei/Sources/claudecodeui" → "claudecodeui"
 */
function extractProjectName(projectPath: string): string {
  const basePath = projectPath.replace(/\/\.worktrees\/[^/]+$/, '');
  return basePath.split('/').pop() || projectPath;
}

interface ArchiveSessionParams {
  sessionId: string;
  projectPath: string;
  provider?: string;
  title?: string | null;
  summary?: string | null;
  model?: string | null;
  messageCount?: number;
  createdAt?: string | null;
  lastActivity?: string | null;
  messages: Array<{
    message_id?: string;
    role?: string;
    content?: string;
    tool_calls?: string;
    created_at?: string;
  }>;
}

export const archiveDb = {
  /**
   * Archive a session with all its messages.
   * Returns true if archived, false if already archived (UNIQUE conflict).
   */
  archiveSession: (params: ArchiveSessionParams): boolean => {
    const branchName = extractBranchName(params.projectPath);
    const projectName = extractProjectName(params.projectPath);

    const archiveTransaction = db.transaction(() => {
      try {
        db.prepare(
          `INSERT INTO archived_sessions
            (original_session_id, project_path, project_name, branch_name, provider,
             title, summary, model, message_count, created_at, last_activity)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          params.sessionId,
          params.projectPath,
          projectName,
          branchName,
          params.provider || 'claude',
          params.title || null,
          params.summary || null,
          params.model || null,
          params.messageCount || params.messages.length,
          params.createdAt || null,
          params.lastActivity || null
        );
      } catch (err: unknown) {
        const sqliteErr = err as { code?: string };
        if (sqliteErr.code === 'SQLITE_CONSTRAINT_UNIQUE') {
          return false;
        }
        throw err;
      }

      const insertMsg = db.prepare(
        `INSERT INTO archived_messages (session_id, message_id, role, content, tool_calls, created_at)
        VALUES (?, ?, ?, ?, ?, ?)`
      );

      for (const msg of params.messages) {
        insertMsg.run(
          params.sessionId,
          msg.message_id || null,
          msg.role || null,
          msg.content || null,
          msg.tool_calls || null,
          msg.created_at || null
        );
      }

      return true;
    });

    return archiveTransaction();
  },

  /**
   * List archived sessions with pagination and optional project filter.
   */
  listArchivedSessions: (
    options: {
      projectPath?: string;
      limit?: number;
      offset?: number;
    } = {}
  ): { sessions: ArchivedSession[]; total: number } => {
    const limit = options.limit || 20;
    const offset = options.offset || 0;

    let whereClause = '';
    const params: (string | number)[] = [];

    if (options.projectPath) {
      const basePath = options.projectPath.replace(/\/\.worktrees\/[^/]+$/, '');
      whereClause = 'WHERE project_path = ? OR project_path LIKE ?';
      params.push(options.projectPath, `${basePath}/.worktrees/%`);
    }

    const total = db
      .prepare(`SELECT COUNT(*) as count FROM archived_sessions ${whereClause}`)
      .get(...params) as { count: number };

    const sessions = db
      .prepare(
        `SELECT * FROM archived_sessions ${whereClause}
       ORDER BY archived_at DESC LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as ArchivedSession[];

    return { sessions, total: total.count };
  },

  /**
   * Check if a provider session has been archived (i.e. user deleted it).
   */
  isSessionArchived: (providerSessionId: string): boolean => {
    const row = db
      .prepare('SELECT 1 FROM archived_sessions WHERE original_session_id = ? LIMIT 1')
      .get(providerSessionId) as { 1: number } | undefined;
    return row !== undefined;
  },

  /**
   * Get a single archived session by original session ID.
   */
  getArchivedSession: (sessionId: string): ArchivedSession | null => {
    return db
      .prepare('SELECT * FROM archived_sessions WHERE original_session_id = ?')
      .get(sessionId) as ArchivedSession | null;
  },

  /**
   * Get messages for an archived session with pagination.
   */
  getArchivedMessages: (
    sessionId: string,
    options: {
      limit?: number;
      offset?: number;
    } = {}
  ): { messages: ArchivedMessage[]; total: number; hasMore: boolean } => {
    const limit = options.limit || 50;
    const offset = options.offset || 0;

    const total = db
      .prepare('SELECT COUNT(*) as count FROM archived_messages WHERE session_id = ?')
      .get(sessionId) as { count: number };

    const messages = db
      .prepare(
        `SELECT * FROM archived_messages WHERE session_id = ?
       ORDER BY created_at ASC LIMIT ? OFFSET ?`
      )
      .all(sessionId, limit, offset) as ArchivedMessage[];

    return {
      messages,
      total: total.count,
      hasMore: offset + limit < total.count,
    };
  },

  /**
   * Full-text search across archived messages.
   */
  searchArchives: (
    query: string,
    options: {
      projectPath?: string;
      limit?: number;
    } = {}
  ): ArchiveSearchResult[] => {
    const limit = options.limit || 100;

    const cleaned = query
      .replace(/['"]/g, '')
      .split(/\s+/)
      .filter((w) => w.length > 0)
      .join(' ');

    if (!cleaned) return [];

    const tokenizer = getFtsTokenizer();
    let useLike = false;
    let ftsParam: string;
    let matchExpr: string;

    if (tokenizer === 'simple') {
      ftsParam = cleaned;
      matchExpr = 'MATCH jieba_query(?)';
    } else {
      if (cleaned.length < 3) {
        useLike = true;
        ftsParam = '';
        matchExpr = '';
      } else {
        ftsParam = cleaned
          .split(/\s+/)
          .map((w) => `"${w}"`)
          .join(' ');
        matchExpr = 'MATCH ?';
      }
    }

    if (useLike) {
      let sql = `
        SELECT
          am.session_id, am.message_id, am.role, am.content,
          substr(am.content, 1, 200) as snippet,
          ars.title as session_title, ars.project_path, ars.archived_at
        FROM archived_messages am
        JOIN archived_sessions ars ON ars.original_session_id = am.session_id
        WHERE am.content LIKE ?
      `;
      const params: (string | number)[] = [`%${cleaned}%`];
      if (options.projectPath) {
        const basePath = options.projectPath.replace(/\/\.worktrees\/[^/]+$/, '');
        sql += ' AND (ars.project_path = ? OR ars.project_path LIKE ?)';
        params.push(options.projectPath, `${basePath}/.worktrees/%`);
      }
      sql += ' ORDER BY am.created_at DESC LIMIT ?';
      params.push(limit);
      return db.prepare(sql).all(...params) as ArchiveSearchResult[];
    }

    let sql = `
      SELECT
        am.session_id,
        am.message_id,
        am.role,
        am.content,
        snippet(archived_messages_fts, 3, '<mark>', '</mark>', '...', 50) as snippet,
        ars.title as session_title,
        ars.project_path,
        ars.archived_at
      FROM archived_messages_fts
      JOIN archived_messages am ON am.id = archived_messages_fts.rowid
      JOIN archived_sessions ars ON ars.original_session_id = am.session_id
      WHERE archived_messages_fts ${matchExpr}
    `;

    const params: (string | number)[] = [ftsParam];

    if (options.projectPath) {
      const basePath = options.projectPath.replace(/\/\.worktrees\/[^/]+$/, '');
      sql += ' AND (ars.project_path = ? OR ars.project_path LIKE ?)';
      params.push(options.projectPath, `${basePath}/.worktrees/%`);
    }

    sql += ' ORDER BY rank LIMIT ?';
    params.push(limit);

    return db.prepare(sql).all(...params) as ArchiveSearchResult[];
  },

  /**
   * Permanently delete an archived session and its messages.
   */
  deleteArchivedSession: (sessionId: string): boolean => {
    const deleteTransaction = db.transaction(() => {
      db.prepare('DELETE FROM archived_messages WHERE session_id = ?').run(sessionId);
      const result = db
        .prepare('DELETE FROM archived_sessions WHERE original_session_id = ?')
        .run(sessionId);
      return result.changes > 0;
    });
    return deleteTransaction();
  },

  /**
   * Backfill null titles with the first user/human message content.
   * Returns number of sessions updated.
   */
  backfillTitles: (): number => {
    const untitled = db
      .prepare(`SELECT original_session_id FROM archived_sessions WHERE title IS NULL`)
      .all() as { original_session_id: string }[];

    let updated = 0;
    const updateStmt = db.prepare(
      `UPDATE archived_sessions SET title = ? WHERE original_session_id = ?`
    );

    for (const row of untitled) {
      const firstMsg = db
        .prepare(
          `SELECT content FROM archived_messages
           WHERE session_id = ? AND (role = 'human' OR role = 'user') AND content IS NOT NULL
           ORDER BY created_at ASC LIMIT 1`
        )
        .get(row.original_session_id) as { content: string } | undefined;

      if (firstMsg?.content) {
        const text = firstMsg.content.trim().replace(/\n+/g, ' ');
        const title = text.length > 100 ? text.slice(0, 97) + '...' : text;
        updateStmt.run(title, row.original_session_id);
        updated++;
      }
    }

    return updated;
  },

  /**
   * Clean up archived sessions older than retentionDays.
   * If retentionDays is 0, skip cleanup (permanent retention).
   */
  cleanupExpiredArchives: (retentionDays: number): number => {
    if (retentionDays <= 0) return 0;

    const cleanupTransaction = db.transaction(() => {
      const expired = db
        .prepare(
          `SELECT original_session_id FROM archived_sessions
         WHERE archived_at < datetime('now', '-' || ? || ' days')`
        )
        .all(retentionDays) as { original_session_id: string }[];

      for (const row of expired) {
        db.prepare('DELETE FROM archived_messages WHERE session_id = ?').run(
          row.original_session_id
        );
      }

      const result = db
        .prepare(
          `DELETE FROM archived_sessions
         WHERE archived_at < datetime('now', '-' || ? || ' days')`
        )
        .run(retentionDays);

      return result.changes;
    });

    return cleanupTransaction();
  },
};
