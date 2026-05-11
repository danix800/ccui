import { db, getFtsTokenizer } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

import type { PermissionPolicy } from '@server/domain/session/permission-policy';
import type { UnknownRecord } from '@shared/models/core/common';

const log = createLogger(import.meta.url);

// Session metadata record interface (DB row)
export interface DbSessionMetadataRow {
  session_id: string;
  project_path: string;
  permission_policy?: string | null;
  tools_settings?: string | null;
  model?: string | null;
  created_at: string;
  updated_at: string;
}

// Tool settings interface for session-level permissions
export interface DbToolsSettings {
  allowedTools?: string[];
  disallowedTools?: string[];
  skipPermissions?: boolean;
}

// Session metadata with parsed permission policy
export interface DbSessionMetadataWithPolicy extends Omit<
  DbSessionMetadataRow,
  'permission_policy' | 'tools_settings'
> {
  permission_policy?: PermissionPolicy | null;
  tools_settings?: DbToolsSettings | null;
}

// Session save options interface
interface SessionSaveOptions {
  permissionPolicy?: PermissionPolicy | null;
  toolsSettings?: DbToolsSettings | null;
  model?: string | null;
}

// Run result from better-sqlite3
interface RunResult {
  changes: number;
}

// Message interface for indexing
export interface DbMessage {
  id: string;
  role: string;
  content: string | MessageContent[];
  tool_calls?: unknown;
  created_at?: string;
}

// Message content item interface
export type MessageContent = {
  type: string;
  text?: string;
} & UnknownRecord;

export type DbMessageContent = MessageContent;

// Message index record interface
interface MessageIndex {
  id: number;
  session_id: string;
  project_path: string;
  message_id: string;
  role: string;
  content: string;
  tool_calls?: string;
  created_at: string;
  indexed_at: string;
}

// Search options interface
interface SearchOptions {
  projectPath?: string | null;
  sessionId?: string | null;
  limit?: number;
  offset?: number;
  role?: string | null;
}

// Search result interface
export interface SearchResult {
  id: number;
  session_id: string;
  project_path: string;
  message_id: string;
  role: string;
  content: string;
  created_at: string;
  snippet: string;
  rank: number;
}

// Search response interface
interface SearchResponse {
  results: SearchResult[];
  total: number;
  limit: number;
  offset: number;
  message?: string;
}

interface SessionMessageRow {
  message_id: string;
  role: string;
  content: string;
  created_at: string;
}

// Count row interface
interface CountRow {
  count: number;
}

// Index status record interface
interface IndexStatus {
  id: number;
  project_path: string;
  session_id: string;
  last_indexed_at?: string;
  last_message_id?: string;
  message_count: number;
  status: string;
  error?: string;
}

// Index status update options interface
interface IndexStatusOptions {
  lastMessageId?: string | null;
  messageCount?: number | null;
  error?: string | null;
}

// Index statistics interface
interface IndexStats {
  totalMessages: number;
  totalSessions: number;
  totalProjects: number;
  indexingStatus: Array<{ status: string; count: number }>;
}

// Session metadata database operations (for persisting session settings like permissionPolicy)
const sessionMetadataDb = {
  // Save or update session metadata
  saveSessionMetadata: (
    _sessionId: string,
    _projectPath: string,
    options: SessionSaveOptions = {}
  ): { sessionId: string; projectPath: string } => {
    const sessionId = _sessionId;
    const projectPath = _projectPath;
    const { permissionPolicy = null, toolsSettings = null, model = null } = options;
    const stmt = db.prepare(`
      INSERT INTO session_metadata (session_id, project_path, permission_policy, tools_settings, model)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET
        permission_policy = COALESCE(excluded.permission_policy, permission_policy),
        tools_settings = COALESCE(excluded.tools_settings, tools_settings),
        model = COALESCE(excluded.model, model),
        updated_at = CURRENT_TIMESTAMP
    `);
    stmt.run(
      sessionId,
      projectPath,
      permissionPolicy ? JSON.stringify(permissionPolicy) : null,
      toolsSettings ? JSON.stringify(toolsSettings) : null,
      model
    );
    return { sessionId, projectPath };
  },

  // Get session metadata
  getSessionMetadata: (sessionId: string): DbSessionMetadataWithPolicy | undefined => {
    const row = db.prepare('SELECT * FROM session_metadata WHERE session_id = ?').get(sessionId) as
      | DbSessionMetadataRow
      | undefined;
    if (row) {
      const parsed: DbSessionMetadataWithPolicy = {
        ...row,
        permission_policy: row.permission_policy ? JSON.parse(row.permission_policy) : null,
        tools_settings: row.tools_settings ? JSON.parse(row.tools_settings) : null,
      };
      return parsed;
    }
    return row;
  },

  // Get permission policy for a session
  getPermissionPolicy: (sessionId: string): PermissionPolicy | null => {
    const row = db
      .prepare('SELECT permission_policy FROM session_metadata WHERE session_id = ?')
      .get(sessionId) as Pick<DbSessionMetadataRow, 'permission_policy'> | undefined;
    if (row && row.permission_policy) {
      return JSON.parse(row.permission_policy);
    }
    return null;
  },

  // Get tools settings for a session
  getToolsSettings: (sessionId: string): DbToolsSettings | null => {
    const row = db
      .prepare('SELECT tools_settings FROM session_metadata WHERE session_id = ?')
      .get(sessionId) as Pick<DbSessionMetadataRow, 'tools_settings'> | undefined;
    if (row && row.tools_settings) {
      return JSON.parse(row.tools_settings);
    }
    return null;
  },

  // Delete session metadata
  deleteSessionMetadata: (sessionId: string): boolean => {
    const stmt = db.prepare('DELETE FROM session_metadata WHERE session_id = ?');
    const result = stmt.run(sessionId) as RunResult;
    return result.changes > 0;
  },

  // Get all sessions for a project
  getSessionsByProject: (_projectPath: string): DbSessionMetadataWithPolicy[] => {
    const projectPath = _projectPath;
    const rows = db
      .prepare('SELECT * FROM session_metadata WHERE project_path = ?')
      .all(projectPath) as DbSessionMetadataRow[];
    return rows.map((row) => ({
      ...row,
      permission_policy: row.permission_policy ? JSON.parse(row.permission_policy) : null,
      tools_settings: row.tools_settings ? JSON.parse(row.tools_settings) : null,
    }));
  },
};

// Message indexing database operations for full-text search
const messageIndexDb = {
  // Initialize FTS tables (called during setup)
  initializeFTS: (): boolean => {
    try {
      // Tables are created in migrations, this is a no-op for now
      log.debug('FTS tables initialized');
      return true;
    } catch (err) {
      const error = err as Error;
      log.error('Failed to initialize FTS', { err: error });
      throw err;
    }
  },

  // Index a single message
  indexMessage: (sessionId: string, projectPath: string, message: DbMessage): boolean => {
    try {
      const stmt = db.prepare(`
        INSERT INTO message_index (session_id, project_path, message_id, role, content, tool_calls, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(session_id, message_id) DO UPDATE SET
          content = excluded.content,
          tool_calls = excluded.tool_calls,
          indexed_at = CURRENT_TIMESTAMP
      `);

      // Extract text content from message
      let content = '';
      if (typeof message.content === 'string') {
        content = message.content;
      } else if (Array.isArray(message.content)) {
        // Handle structured content (e.g., text + tool use)
        content = message.content
          .filter((item) => item.type === 'text')
          .map((item) => item.text || '')
          .join('\n');
      }

      // Serialize tool calls if present
      const toolCalls = message.tool_calls ? JSON.stringify(message.tool_calls) : null;

      stmt.run(
        sessionId,
        projectPath,
        message.id,
        message.role,
        content,
        toolCalls,
        message.created_at || new Date().toISOString()
      );

      return true;
    } catch (_err) {
      const error = _err as Error;
      log.error('Failed to index message', { err: error });
      return false;
    }
  },

  // Batch index multiple messages
  indexMessages: (sessionId: string, projectPath: string, messages: DbMessage[]): number => {
    const indexed = db.transaction(() => {
      let count = 0;
      for (const message of messages) {
        if (messageIndexDb.indexMessage(sessionId, projectPath, message)) {
          count++;
        }
      }
      return count;
    })();

    return indexed;
  },

  // Full-text search across all messages
  search: (query: string, options: SearchOptions = {}): SearchResponse => {
    try {
      const { projectPath = null, sessionId = null, limit = 50, offset = 0, role = null } = options;

      // Check if there are any indexed messages first
      const messageCount = db
        .prepare('SELECT COUNT(*) as count FROM message_index')
        .get() as CountRow;
      if (messageCount.count === 0) {
        return {
          results: [],
          total: 0,
          limit,
          offset,
          message: 'No messages indexed yet. Indexing is in progress.',
        };
      }

      // Sanitize query for FTS5 - escape special characters
      const cleaned = query.replace(/["*+():^-]/g, ' ').trim();

      if (!cleaned) {
        return {
          results: [],
          total: 0,
          limit,
          offset,
        };
      }

      const tokenizer = getFtsTokenizer();
      let sanitizedQuery: string;
      let matchExpr: string;
      let useLike = false;

      if (tokenizer === 'simple') {
        // jieba_query() does word-level segmentation for more precise matching
        sanitizedQuery = cleaned;
        matchExpr = 'MATCH jieba_query(?)';
      } else {
        // trigram requires >= 3 chars
        if (cleaned.length < 3) {
          useLike = true;
          sanitizedQuery = '';
          matchExpr = '';
        } else {
          sanitizedQuery = `"${cleaned}"`;
          matchExpr = 'MATCH ?';
        }
      }

      if (useLike) {
        // Fallback to LIKE for short trigram queries
        let likeQuery = `
          SELECT mi.id, mi.session_id, mi.project_path, mi.message_id,
            mi.role, mi.content, mi.created_at, '' as snippet, 0 as rank
          FROM message_index mi WHERE mi.content LIKE ?
        `;
        const likeParams: (string | number)[] = [`%${cleaned}%`];
        if (projectPath) {
          likeQuery += ' AND mi.project_path = ?';
          likeParams.push(projectPath);
        }
        if (sessionId) {
          likeQuery += ' AND mi.session_id = ?';
          likeParams.push(sessionId);
        }
        if (role) {
          likeQuery += ' AND mi.role = ?';
          likeParams.push(role);
        }
        likeQuery += ' ORDER BY mi.created_at DESC LIMIT ? OFFSET ?';
        likeParams.push(limit, offset);
        const results = db.prepare(likeQuery).all(...likeParams) as SearchResult[];

        let likeCount = `SELECT COUNT(*) as total FROM message_index mi WHERE mi.content LIKE ?`;
        const likeCountParams: (string | number)[] = [`%${cleaned}%`];
        if (projectPath) {
          likeCount += ' AND mi.project_path = ?';
          likeCountParams.push(projectPath);
        }
        if (sessionId) {
          likeCount += ' AND mi.session_id = ?';
          likeCountParams.push(sessionId);
        }
        if (role) {
          likeCount += ' AND mi.role = ?';
          likeCountParams.push(role);
        }
        const { total } = db.prepare(likeCount).get(...likeCountParams) as { total: number };

        return { results, total, limit, offset };
      }

      // Build the search query
      let baseQuery = `
        SELECT
          mi.id,
          mi.session_id,
          mi.project_path,
          mi.message_id,
          mi.role,
          mi.content,
          mi.created_at,
          snippet(messages_fts, 4, '<mark>', '</mark>', '...', 50) as snippet,
          rank
        FROM message_index mi
        JOIN messages_fts ON mi.id = messages_fts.rowid
        WHERE messages_fts ${matchExpr}
      `;

      const params: (string | number)[] = [sanitizedQuery];

      // Add filters
      if (projectPath) {
        baseQuery += ' AND mi.project_path = ?';
        params.push(projectPath);
      }
      if (sessionId) {
        baseQuery += ' AND mi.session_id = ?';
        params.push(sessionId);
      }
      if (role) {
        baseQuery += ' AND mi.role = ?';
        params.push(role);
      }

      baseQuery += ' ORDER BY rank DESC, mi.created_at DESC LIMIT ? OFFSET ?';
      params.push(limit, offset);

      const results = db.prepare(baseQuery).all(...params) as SearchResult[];

      // Get total count for pagination
      let countQuery = `
        SELECT COUNT(*) as total
        FROM message_index mi
        JOIN messages_fts ON mi.id = messages_fts.rowid
        WHERE messages_fts ${matchExpr}
      `;
      const countParams: (string | number)[] = [sanitizedQuery];

      if (projectPath) {
        countQuery += ' AND mi.project_path = ?';
        countParams.push(projectPath);
      }
      if (sessionId) {
        countQuery += ' AND mi.session_id = ?';
        countParams.push(sessionId);
      }
      if (role) {
        countQuery += ' AND mi.role = ?';
        countParams.push(role);
      }

      const { total } = db.prepare(countQuery).get(...countParams) as { total: number };

      return {
        results,
        total,
        limit,
        offset,
      };
    } catch (_err) {
      const error = _err as Error;
      log.error('Search failed', { err: error });
      throw _err;
    }
  },

  // Batch resolve provider session IDs to app_session_ids
  resolveAppSessionIds: (providerSessionIds: string[]): Record<string, string> => {
    if (providerSessionIds.length === 0) return {};
    const placeholders = providerSessionIds.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT provider_session_id, app_session_id FROM app_sessions WHERE provider_session_id IN (${placeholders})`
      )
      .all(...providerSessionIds) as { provider_session_id: string; app_session_id: string }[];
    const map: Record<string, string> = {};
    for (const row of rows) {
      map[row.provider_session_id] = row.app_session_id;
    }
    return map;
  },

  // Get messages for a session from the index (used for app sessions)
  getMessagesBySession: (
    sessionId: string,
    options: { limit?: number | null; offset?: number } = {}
  ): {
    messages: SessionMessageRow[];
    total: number;
    hasMore: boolean;
    offset: number;
    limit: number | null;
  } => {
    const { limit = null, offset = 0 } = options;
    const totalRow = db
      .prepare('SELECT COUNT(*) as count FROM message_index WHERE session_id = ?')
      .get(sessionId) as CountRow;
    const total = totalRow?.count ?? 0;

    let messages: SessionMessageRow[] = [];
    if (limit === null) {
      messages = db
        .prepare(
          'SELECT message_id, role, content, created_at FROM message_index WHERE session_id = ? ORDER BY created_at ASC'
        )
        .all(sessionId) as SessionMessageRow[];
      return { messages, total, hasMore: false, offset, limit };
    }

    const rows = db
      .prepare(
        'SELECT message_id, role, content, created_at FROM message_index WHERE session_id = ? ORDER BY created_at ASC LIMIT ? OFFSET ?'
      )
      .all(sessionId, limit, offset) as SessionMessageRow[];

    messages = rows;
    const hasMore = offset + limit < total;
    return { messages, total, hasMore, offset, limit };
  },

  // Get indexing statistics
  getIndexStats: (): IndexStats => {
    try {
      const totalMessages = db
        .prepare('SELECT COUNT(*) as count FROM message_index')
        .get() as CountRow;
      const totalSessions = db
        .prepare('SELECT COUNT(DISTINCT session_id) as count FROM message_index')
        .get() as CountRow;
      const totalProjects = db
        .prepare('SELECT COUNT(DISTINCT project_path) as count FROM message_index')
        .get() as CountRow;

      const statusStats = db
        .prepare(
          `
        SELECT status, COUNT(*) as count
        FROM index_status
        GROUP BY status
      `
        )
        .all() as Array<{ status: string; count: number }>;

      return {
        totalMessages: totalMessages.count,
        totalSessions: totalSessions.count,
        totalProjects: totalProjects.count,
        indexingStatus: statusStats,
      };
    } catch (_err) {
      const error = _err as Error;
      log.error('Failed to get index stats', { err: error });
      throw _err;
    }
  },

  // Delete session index
  deleteSessionIndex: (sessionId: string): boolean => {
    try {
      db.prepare('DELETE FROM message_index WHERE session_id = ?').run(sessionId);
      db.prepare('DELETE FROM index_status WHERE session_id = ?').run(sessionId);
      return true;
    } catch (_err) {
      const error = _err as Error;
      const msg = error.message || '';
      if (msg.includes('SQL logic error') || msg.includes('fts5')) {
        log.warn('FTS5 trigger error during session index delete, attempting recovery', {
          sessionId,
          err: msg,
        });
        try {
          db.prepare(
            'DELETE FROM messages_fts WHERE rowid IN (SELECT rowid FROM message_index WHERE session_id = ?)'
          ).run(sessionId);
          db.exec('DROP TRIGGER IF EXISTS message_index_ad');
          db.prepare('DELETE FROM message_index WHERE session_id = ?').run(sessionId);
          db.exec(`
            CREATE TRIGGER IF NOT EXISTS message_index_ad AFTER DELETE ON message_index BEGIN
              DELETE FROM messages_fts WHERE rowid = old.rowid;
            END;
          `);
          db.prepare('DELETE FROM index_status WHERE session_id = ?').run(sessionId);
          log.info('FTS5 recovery succeeded for session index delete', { sessionId });
          return true;
        } catch (recoveryErr) {
          log.error('FTS5 recovery also failed for session index delete', {
            sessionId,
            err: (recoveryErr as Error).message,
          });
          return false;
        }
      }
      log.error('Failed to delete session index', { err: error });
      return false;
    }
  },

  // Update index status
  updateIndexStatus: (
    _projectPath: string,
    _sessionId: string,
    status: string,
    options: IndexStatusOptions = {}
  ): boolean => {
    try {
      const { lastMessageId = null, messageCount = null, error = null } = options;
      const projectPath = _projectPath;
      const sessionId = _sessionId;
      const stmt = db.prepare(`
        INSERT INTO index_status (project_path, session_id, status, last_indexed_at, last_message_id, message_count, error)
        VALUES (?, ?, ?, CURRENT_TIMESTAMP, ?, ?, ?)
        ON CONFLICT(project_path, session_id) DO UPDATE SET
          status = excluded.status,
          last_indexed_at = CURRENT_TIMESTAMP,
          last_message_id = COALESCE(excluded.last_message_id, last_message_id),
          message_count = COALESCE(excluded.message_count, message_count),
          error = excluded.error
      `);

      stmt.run(projectPath, sessionId, status, lastMessageId, messageCount, error);
      return true;
    } catch (_err) {
      const error = _err as Error;
      log.error('Failed to update index status', { err: error });
      return false;
    }
  },

  // Get index status for a session
  getIndexStatus: (projectPath: string, sessionId: string): IndexStatus | null => {
    try {
      return (
        (db
          .prepare('SELECT * FROM index_status WHERE project_path = ? AND session_id = ?')
          .get(projectPath, sessionId) as IndexStatus | undefined) || null
      );
    } catch (_err) {
      const error = _err as Error;
      log.error('Failed to get index status', { err: error });
      return null;
    }
  },
};

export { sessionMetadataDb, messageIndexDb };
export type { MessageIndex, SearchOptions, SearchResponse, IndexStatus, IndexStats };
