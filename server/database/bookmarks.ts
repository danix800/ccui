import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

// ============================================================================
// Types
// ============================================================================

export interface BookmarkRow {
  id: number;
  session_id: string;
  message_id: string;
  created_at: string;
}

export interface Bookmark {
  id: number;
  sessionId: string;
  messageId: string;
  createdAt: string;
}

// ============================================================================
// Row → Domain conversion
// ============================================================================

function rowToBookmark(row: BookmarkRow): Bookmark {
  return {
    id: row.id,
    sessionId: row.session_id,
    messageId: row.message_id,
    createdAt: row.created_at,
  };
}

// ============================================================================
// Database operations
// ============================================================================

export const bookmarkDb = {
  /**
   * Toggle a bookmark: if it exists, delete it; otherwise, insert it.
   */
  toggle(
    sessionId: string,
    messageId: string
  ): { action: 'added' | 'removed'; bookmark: Bookmark | null } {
    log.debug('toggle bookmark', { sessionId, messageId });

    const existing = db
      .prepare('SELECT * FROM message_bookmarks WHERE session_id = ? AND message_id = ?')
      .get(sessionId, messageId) as BookmarkRow | undefined;

    if (existing) {
      db.prepare('DELETE FROM message_bookmarks WHERE session_id = ? AND message_id = ?').run(
        sessionId,
        messageId
      );
      return { action: 'removed', bookmark: null };
    }

    db.prepare('INSERT INTO message_bookmarks (session_id, message_id) VALUES (?, ?)').run(
      sessionId,
      messageId
    );

    const row = db
      .prepare('SELECT * FROM message_bookmarks WHERE session_id = ? AND message_id = ?')
      .get(sessionId, messageId) as BookmarkRow;

    return { action: 'added', bookmark: rowToBookmark(row) };
  },

  /**
   * Get all bookmarks for a session, ordered by creation time.
   */
  getBySession(sessionId: string): Bookmark[] {
    log.debug('get bookmarks by session', { sessionId });
    const rows = db
      .prepare('SELECT * FROM message_bookmarks WHERE session_id = ? ORDER BY created_at ASC')
      .all(sessionId) as BookmarkRow[];
    return rows.map(rowToBookmark);
  },

  /**
   * Delete a specific bookmark.
   */
  delete(sessionId: string, messageId: string): boolean {
    log.debug('delete bookmark', { sessionId, messageId });
    const result = db
      .prepare('DELETE FROM message_bookmarks WHERE session_id = ? AND message_id = ?')
      .run(sessionId, messageId);
    return result.changes > 0;
  },
};
