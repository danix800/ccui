import { db } from './connection.js';

// Master messages database operations (for cross-session coordination)
const masterMessagesDb = {
  // Create a new message from a child session to AI Master
  createMessage: (fromSessionId, fromProjectPath, type, summary, options = {}) => {
    try {
      const { priority = 'normal', details = null, suggestedTarget = null } = options;
      const stmt = db.prepare(`
        INSERT INTO master_messages (from_session_id, from_project_path, type, priority, summary, details, suggested_target)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      const result = stmt.run(
        fromSessionId,
        fromProjectPath,
        type,
        priority,
        summary,
        details ? JSON.stringify(details) : null,
        suggestedTarget
      );
      return { id: result.lastInsertRowid, fromSessionId, type, summary };
    } catch (err) {
      throw err;
    }
  },

  // Get pending messages (for AI Master to poll)
  getPendingMessages: (options = {}) => {
    try {
      const { limit = 50, priority = null, type = null } = options;
      let query = 'SELECT * FROM master_messages WHERE status = ?';
      const params = ['pending'];

      if (priority) {
        query += ' AND priority = ?';
        params.push(priority);
      }
      if (type) {
        query += ' AND type = ?';
        params.push(type);
      }

      // Order by priority (urgent > high > normal > low) and then by created_at
      query += ` ORDER BY
        CASE priority
          WHEN 'urgent' THEN 1
          WHEN 'high' THEN 2
          WHEN 'normal' THEN 3
          WHEN 'low' THEN 4
          ELSE 5
        END,
        created_at ASC
        LIMIT ?`;
      params.push(limit);

      const rows = db.prepare(query).all(...params);
      // Parse JSON details
      return rows.map(row => ({
        ...row,
        details: row.details ? JSON.parse(row.details) : null
      }));
    } catch (err) {
      throw err;
    }
  },

  // Get a message by ID
  getMessage: (messageId) => {
    try {
      const row = db.prepare('SELECT * FROM master_messages WHERE id = ?').get(messageId);
      if (row && row.details) {
        row.details = JSON.parse(row.details);
      }
      return row;
    } catch (err) {
      throw err;
    }
  },

  // Mark a message as being processed
  markProcessing: (messageId, handledBy) => {
    try {
      const stmt = db.prepare(`
        UPDATE master_messages
        SET status = 'processing', handled_by = ?
        WHERE id = ? AND status = 'pending'
      `);
      const result = stmt.run(handledBy, messageId);
      return result.changes > 0;
    } catch (err) {
      throw err;
    }
  },

  // Mark a message as handled
  markHandled: (messageId, handledBy, response = null) => {
    try {
      const stmt = db.prepare(`
        UPDATE master_messages
        SET status = 'handled', handled_by = ?, handled_at = CURRENT_TIMESTAMP, response = ?
        WHERE id = ?
      `);
      const result = stmt.run(handledBy, response, messageId);
      return result.changes > 0;
    } catch (err) {
      throw err;
    }
  },

  // Dismiss a message (won't be handled)
  dismissMessage: (messageId, handledBy, response = null) => {
    try {
      const stmt = db.prepare(`
        UPDATE master_messages
        SET status = 'dismissed', handled_by = ?, handled_at = CURRENT_TIMESTAMP, response = ?
        WHERE id = ?
      `);
      const result = stmt.run(handledBy, response, messageId);
      return result.changes > 0;
    } catch (err) {
      throw err;
    }
  },

  // Get message statistics
  getStats: () => {
    try {
      const stats = db.prepare(`
        SELECT
          status,
          COUNT(*) as count
        FROM master_messages
        GROUP BY status
      `).all();

      const priorityStats = db.prepare(`
        SELECT
          priority,
          COUNT(*) as count
        FROM master_messages
        WHERE status = 'pending'
        GROUP BY priority
      `).all();

      return { byStatus: stats, pendingByPriority: priorityStats };
    } catch (err) {
      throw err;
    }
  },

  // Get recent messages (for history/audit)
  getRecentMessages: (limit = 100) => {
    try {
      const rows = db.prepare(`
        SELECT * FROM master_messages
        ORDER BY created_at DESC
        LIMIT ?
      `).all(limit);
      return rows.map(row => ({
        ...row,
        details: row.details ? JSON.parse(row.details) : null
      }));
    } catch (err) {
      throw err;
    }
  }
};

export { masterMessagesDb };