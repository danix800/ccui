import { db } from '@server/database/connection';
import { emitEvent } from '@server/services/event-bus';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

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
  details?: unknown | null;
}

function parseJson(value: string): unknown {
  const parsed: unknown = JSON.parse(value);
  return parsed;
}

// Run result from better-sqlite3
interface RunResult {
  lastInsertRowid: number | bigint;
  changes: number;
}

// S3 Event Bus — emit message_status_changed. Looks up routing fields from
// the row so callers don't need to thread them through. Wrapped so a Bus
// failure never poisons the source UPDATE.
function emitStatusChanged(
  messageId: number,
  newStatus: string,
  handledBy: string,
  response: string | null = null
): void {
  try {
    const row = db
      .prepare('SELECT from_session_id, from_project_path FROM master_messages WHERE id = ?')
      .get(messageId) as { from_session_id: string; from_project_path: string } | undefined;
    emitEvent({
      source: 'messages',
      event_type: 'message_status_changed',
      session_id: row?.from_session_id ?? null,
      project_path: row?.from_project_path ?? null,
      source_pk: String(messageId),
      payload: { status: newStatus, handled_by: handledBy, response },
    });
  } catch (err) {
    log.warn('event-bus emit failed for status change (continuing)', { err, messageId, newStatus });
  }
}

// Create message options interface
interface CreateMessageOptions {
  priority?: string;
  details?: unknown | null;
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

    // S3 Event Bus — must never break the source write.
    try {
      emitEvent({
        source: 'messages',
        event_type: 'message_created',
        session_id: fromSessionId,
        project_path: fromProjectPath,
        source_pk: String(result.lastInsertRowid),
        payload: { type, priority, summary, status: 'pending' },
      });
    } catch (err) {
      log.warn('event-bus emit failed for createMessage (continuing)', {
        err,
        messageId: result.lastInsertRowid,
      });
    }

    return { id: result.lastInsertRowid, fromSessionId, type, summary };
  },

  // Get pending messages (for AI Master to poll)
  getPendingMessages: (
    options: GetPendingMessagesOptions = {}
  ): MasterMessageWithParsedDetails[] => {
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
    return rows.map((row) => ({
      ...row,
      details: row.details ? parseJson(row.details) : null,
    }));
  },

  // Get a message by ID
  getMessage: (messageId: number): MasterMessageWithParsedDetails | undefined => {
    const row = db.prepare('SELECT * FROM master_messages WHERE id = ?').get(messageId) as
      | MasterMessage
      | undefined;
    if (row) {
      return {
        ...row,
        details: row.details ? parseJson(row.details) : null,
      };
    }
    return row;
  },

  // Mark a message as being processed
  markProcessing: (messageId: number, handledBy: string): boolean => {
    const stmt = db.prepare(`
      UPDATE master_messages
      SET status = 'processing', handled_by = ?
      WHERE id = ? AND status = 'pending'
    `);
    const result = stmt.run(handledBy, messageId) as RunResult;
    if (result.changes > 0) emitStatusChanged(messageId, 'processing', handledBy);
    return result.changes > 0;
  },

  // Mark a message as handled
  markHandled: (messageId: number, handledBy: string, response: string | null = null): boolean => {
    const stmt = db.prepare(`
      UPDATE master_messages
      SET status = 'handled', handled_by = ?, handled_at = CURRENT_TIMESTAMP, response = ?
      WHERE id = ?
    `);
    const result = stmt.run(handledBy, response, messageId) as RunResult;
    if (result.changes > 0) emitStatusChanged(messageId, 'handled', handledBy, response);
    return result.changes > 0;
  },

  // Dismiss a message (won't be handled)
  dismissMessage: (
    messageId: number,
    handledBy: string,
    response: string | null = null
  ): boolean => {
    const stmt = db.prepare(`
      UPDATE master_messages
      SET status = 'dismissed', handled_by = ?, handled_at = CURRENT_TIMESTAMP, response = ?
      WHERE id = ?
    `);
    const result = stmt.run(handledBy, response, messageId) as RunResult;
    if (result.changes > 0) emitStatusChanged(messageId, 'dismissed', handledBy, response);
    return result.changes > 0;
  },

  // Get message statistics
  getStats: (): MessageStats => {
    const stats = db
      .prepare(
        `
      SELECT
        status,
        COUNT(*) as count
      FROM master_messages
      GROUP BY status
    `
      )
      .all() as Array<{ status: string; count: number }>;

    const priorityStats = db
      .prepare(
        `
      SELECT
        priority,
        COUNT(*) as count
      FROM master_messages
      WHERE status = 'pending'
      GROUP BY priority
    `
      )
      .all() as Array<{ priority: string; count: number }>;

    return { byStatus: stats, pendingByPriority: priorityStats };
  },

  // Get recent messages (for history/audit)
  getRecentMessages: (limit: number = 100): MasterMessageWithParsedDetails[] => {
    const rows = db
      .prepare(
        `
      SELECT * FROM master_messages
      ORDER BY created_at DESC
      LIMIT ?
    `
      )
      .all(limit) as MasterMessage[];
    return rows.map((row) => ({
      ...row,
      details: row.details ? parseJson(row.details) : null,
    }));
  },
};

export { masterMessagesDb };
export type {
  MasterMessage,
  MasterMessageWithParsedDetails,
  CreateMessageOptions,
  CreateMessageResult,
  MessageStats,
};
