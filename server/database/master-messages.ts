import { db } from './connection.js';

// Master message record interface
interface MasterMessage {
  id: number;
  from_session_id: string;
  from_project_path: string;
  type: string;
  priority: string;
  summary: string;
  details?: string | null;
  suggested_target?: string | null;
  status: string;
  handled_by?: string | null;
  handled_at?: string | null;
  response?: string | null;
  created_at: string;
}

// Master message with parsed details
interface MasterMessageWithParsedDetails extends Omit<MasterMessage, 'details'> {
  details?: any | null;
}

// Run result from better-sqlite3
interface RunResult {
  lastInsertRowid: number | bigint;
  changes: number;
}

// Create message options interface
interface CreateMessageOptions {
  priority?: string;
  details?: any | null;
  suggestedTarget?: string | null;
}

// Get pending messages options interface
interface GetPendingMessagesOptions {
  limit?: number;
  priority?: string | null;
  type?: string | null;
}

// Create message result interface
interface CreateMessageResult {
  id: number | bigint;
  fromSessionId: string;
  type: string;
  summary: string;
}

// Message statistics interface
interface MessageStats {
  byStatus: Array<{ status: string; count: number }>;
  pendingByPriority: Array<{ priority: string; count: number }>;
}

// Master messages database operations (for cross-session coordination)
const masterMessagesDb = {
  // Create a new message from a child session to AI Master
  createMessage: (
    fromSessionId: string,
    fromProjectPath: string,
    type: string,
    summary: string,
    options: CreateMessageOptions = {}
  ): CreateMessageResult => {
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
      ) as RunResult;
      return { id: result.lastInsertRowid, fromSessionId, type, summary };
    } catch (err) {
      throw err;
    }
  },

  // Get pending messages (for AI Master to poll)
  getPendingMessages: (options: GetPendingMessagesOptions = {}): MasterMessageWithParsedDetails[] => {
    try {
      const { limit = 50, priority = null, type = null } = options;
      let query = 'SELECT * FROM master_messages WHERE status = ?';
      const params: (string | number)[] = ['pending'];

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

      const rows = db.prepare(query).all(...params) as MasterMessage[];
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
  getMessage: (messageId: number): MasterMessageWithParsedDetails | undefined => {
    try {
      const row = db.prepare('SELECT * FROM master_messages WHERE id = ?').get(messageId) as MasterMessage | undefined;
      if (row) {
        return {
          ...row,
          details: row.details ? JSON.parse(row.details) : null
        };
      }
      return row;
    } catch (err) {
      throw err;
    }
  },

  // Mark a message as being processed
  markProcessing: (messageId: number, handledBy: string): boolean => {
    try {
      const stmt = db.prepare(`
        UPDATE master_messages
        SET status = 'processing', handled_by = ?
        WHERE id = ? AND status = 'pending'
      `);
      const result = stmt.run(handledBy, messageId) as RunResult;
      return result.changes > 0;
    } catch (err) {
      throw err;
    }
  },

  // Mark a message as handled
  markHandled: (messageId: number, handledBy: string, response: string | null = null): boolean => {
    try {
      const stmt = db.prepare(`
        UPDATE master_messages
        SET status = 'handled', handled_by = ?, handled_at = CURRENT_TIMESTAMP, response = ?
        WHERE id = ?
      `);
      const result = stmt.run(handledBy, response, messageId) as RunResult;
      return result.changes > 0;
    } catch (err) {
      throw err;
    }
  },

  // Dismiss a message (won't be handled)
  dismissMessage: (messageId: number, handledBy: string, response: string | null = null): boolean => {
    try {
      const stmt = db.prepare(`
        UPDATE master_messages
        SET status = 'dismissed', handled_by = ?, handled_at = CURRENT_TIMESTAMP, response = ?
        WHERE id = ?
      `);
      const result = stmt.run(handledBy, response, messageId) as RunResult;
      return result.changes > 0;
    } catch (err) {
      throw err;
    }
  },

  // Get message statistics
  getStats: (): MessageStats => {
    try {
      const stats = db.prepare(`
        SELECT
          status,
          COUNT(*) as count
        FROM master_messages
        GROUP BY status
      `).all() as Array<{ status: string; count: number }>;

      const priorityStats = db.prepare(`
        SELECT
          priority,
          COUNT(*) as count
        FROM master_messages
        WHERE status = 'pending'
        GROUP BY priority
      `).all() as Array<{ priority: string; count: number }>;

      return { byStatus: stats, pendingByPriority: priorityStats };
    } catch (err) {
      throw err;
    }
  },

  // Get recent messages (for history/audit)
  getRecentMessages: (limit: number = 100): MasterMessageWithParsedDetails[] => {
    try {
      const rows = db.prepare(`
        SELECT * FROM master_messages
        ORDER BY created_at DESC
        LIMIT ?
      `).all(limit) as MasterMessage[];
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
export type {
  MasterMessage,
  MasterMessageWithParsedDetails,
  CreateMessageOptions,
  CreateMessageResult,
  MessageStats
};