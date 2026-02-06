import { db } from './connection.js';

// Session metadata database operations (for persisting session settings like permissionPolicy)
const sessionMetadataDb = {
  // Save or update session metadata
  saveSessionMetadata: (sessionId, projectPath, options = {}) => {
    try {
      const { permissionPolicy = null, model = null } = options;
      const stmt = db.prepare(`
        INSERT INTO session_metadata (session_id, project_path, permission_policy, model)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(session_id) DO UPDATE SET
          permission_policy = COALESCE(excluded.permission_policy, permission_policy),
          model = COALESCE(excluded.model, model),
          updated_at = CURRENT_TIMESTAMP
      `);
      stmt.run(
        sessionId,
        projectPath,
        permissionPolicy ? JSON.stringify(permissionPolicy) : null,
        model
      );
      return { sessionId, projectPath };
    } catch (err) {
      throw err;
    }
  },

  // Get session metadata
  getSessionMetadata: (sessionId) => {
    try {
      const row = db.prepare('SELECT * FROM session_metadata WHERE session_id = ?').get(sessionId);
      if (row && row.permission_policy) {
        row.permission_policy = JSON.parse(row.permission_policy);
      }
      return row;
    } catch (err) {
      throw err;
    }
  },

  // Get permission policy for a session
  getPermissionPolicy: (sessionId) => {
    try {
      const row = db.prepare('SELECT permission_policy FROM session_metadata WHERE session_id = ?').get(sessionId);
      if (row && row.permission_policy) {
        return JSON.parse(row.permission_policy);
      }
      return null;
    } catch (err) {
      throw err;
    }
  },

  // Delete session metadata
  deleteSessionMetadata: (sessionId) => {
    try {
      const stmt = db.prepare('DELETE FROM session_metadata WHERE session_id = ?');
      const result = stmt.run(sessionId);
      return result.changes > 0;
    } catch (err) {
      throw err;
    }
  },

  // Get all sessions for a project
  getSessionsByProject: (projectPath) => {
    try {
      const rows = db.prepare('SELECT * FROM session_metadata WHERE project_path = ?').all(projectPath);
      return rows.map(row => ({
        ...row,
        permission_policy: row.permission_policy ? JSON.parse(row.permission_policy) : null
      }));
    } catch (err) {
      throw err;
    }
  }
};

// Message indexing database operations for full-text search
const messageIndexDb = {
  // Initialize FTS tables (called during setup)
  initializeFTS: () => {
    try {
      // Tables are created in migrations, this is a no-op for now
      console.log('[DEBUG] FTS tables initialized');
      return true;
    } catch (err) {
      console.error('[ERROR] Failed to initialize FTS:', err.message);
      throw err;
    }
  },

  // Index a single message
  indexMessage: (sessionId, projectPath, message) => {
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
          .filter(item => item.type === 'text')
          .map(item => item.text)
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
    } catch (err) {
      console.error('[ERROR] Failed to index message:', err.message);
      return false;
    }
  },

  // Batch index multiple messages
  indexMessages: (sessionId, projectPath, messages) => {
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
  search: (query, options = {}) => {
    try {
      const {
        projectPath = null,
        sessionId = null,
        limit = 50,
        offset = 0,
        role = null
      } = options;

      // Check if there are any indexed messages first
      const messageCount = db.prepare('SELECT COUNT(*) as count FROM message_index').get().count;
      if (messageCount === 0) {
        return {
          results: [],
          total: 0,
          limit,
          offset,
          message: 'No messages indexed yet. Indexing is in progress.'
        };
      }

      // Sanitize query for FTS5 - escape special characters and wrap in quotes for phrase search
      // FTS5 special characters: " * - + ( ) : ^
      const sanitizedQuery = query
        .replace(/["\*\-\+\(\)\:\^]/g, ' ')  // Replace special chars with space
        .trim()
        .split(/\s+/)                         // Split into words
        .filter(word => word.length > 0)      // Remove empty strings
        .map(word => `"${word}"`)             // Quote each word for exact match
        .join(' ');                           // Join with space (implicit AND)

      if (!sanitizedQuery) {
        return {
          results: [],
          total: 0,
          limit,
          offset
        };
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
        WHERE messages_fts MATCH ?
      `;

      const params = [sanitizedQuery];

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

      const results = db.prepare(baseQuery).all(...params);

      // Get total count for pagination
      let countQuery = `
        SELECT COUNT(*) as total
        FROM message_index mi
        JOIN messages_fts ON mi.id = messages_fts.rowid
        WHERE messages_fts MATCH ?
      `;
      const countParams = [sanitizedQuery];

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

      const { total } = db.prepare(countQuery).get(...countParams);

      return {
        results,
        total,
        limit,
        offset
      };
    } catch (err) {
      console.error('[ERROR] Search failed:', err.message);
      throw err;
    }
  },

  // Get indexing statistics
  getIndexStats: () => {
    try {
      const totalMessages = db.prepare('SELECT COUNT(*) as count FROM message_index').get().count;
      const totalSessions = db.prepare('SELECT COUNT(DISTINCT session_id) as count FROM message_index').get().count;
      const totalProjects = db.prepare('SELECT COUNT(DISTINCT project_path) as count FROM message_index').get().count;

      const statusStats = db.prepare(`
        SELECT status, COUNT(*) as count
        FROM index_status
        GROUP BY status
      `).all();

      return {
        totalMessages,
        totalSessions,
        totalProjects,
        indexingStatus: statusStats
      };
    } catch (err) {
      console.error('[ERROR] Failed to get index stats:', err.message);
      throw err;
    }
  },

  // Delete session index
  deleteSessionIndex: (sessionId) => {
    try {
      db.prepare('DELETE FROM message_index WHERE session_id = ?').run(sessionId);
      db.prepare('DELETE FROM index_status WHERE session_id = ?').run(sessionId);
      return true;
    } catch (err) {
      console.error('[ERROR] Failed to delete session index:', err.message);
      return false;
    }
  },

  // Update index status
  updateIndexStatus: (projectPath, sessionId, status, options = {}) => {
    try {
      const { lastMessageId = null, messageCount = null, error = null } = options;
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
    } catch (err) {
      console.error('[ERROR] Failed to update index status:', err.message);
      return false;
    }
  },

  // Get index status for a session
  getIndexStatus: (projectPath, sessionId) => {
    try {
      return db.prepare('SELECT * FROM index_status WHERE project_path = ? AND session_id = ?')
        .get(projectPath, sessionId);
    } catch (err) {
      console.error('[ERROR] Failed to get index status:', err.message);
      return null;
    }
  }
};

export { sessionMetadataDb, messageIndexDb };