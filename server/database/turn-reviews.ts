import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

// ============================================================================
// Types
// ============================================================================

export type TurnRating = 'good' | 'poor';

export interface TurnReviewRow {
  id: number;
  session_id: string;
  turn_index: number;
  rating: string;
  reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface TurnReview {
  id: number;
  sessionId: string;
  turnIndex: number;
  rating: TurnRating;
  reason: string | null;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// Row → Domain conversion
// ============================================================================

function rowToReview(row: TurnReviewRow): TurnReview {
  return {
    id: row.id,
    sessionId: row.session_id,
    turnIndex: row.turn_index,
    rating: row.rating as TurnRating,
    reason: row.reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ============================================================================
// Database operations
// ============================================================================

const turnReviewDb = {
  /**
   * Upsert a turn review (insert or update on conflict).
   */
  upsert: (
    sessionId: string,
    turnIndex: number,
    rating: TurnRating,
    reason?: string | null
  ): TurnReview => {
    log.debug('upsert turn review', { sessionId, turnIndex, rating });

    const stmt = db.prepare(`
      INSERT INTO session_turn_reviews (session_id, turn_index, rating, reason)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(session_id, turn_index) DO UPDATE SET
        rating = excluded.rating,
        reason = excluded.reason,
        updated_at = CURRENT_TIMESTAMP
    `);
    stmt.run(sessionId, turnIndex, rating, reason ?? null);

    const row = db
      .prepare('SELECT * FROM session_turn_reviews WHERE session_id = ? AND turn_index = ?')
      .get(sessionId, turnIndex) as TurnReviewRow;

    return rowToReview(row);
  },

  /**
   * Get all reviews for a session.
   */
  getBySession: (sessionId: string): TurnReview[] => {
    log.debug('get reviews by session', { sessionId });
    const rows = db
      .prepare('SELECT * FROM session_turn_reviews WHERE session_id = ? ORDER BY turn_index ASC')
      .all(sessionId) as TurnReviewRow[];
    return rows.map(rowToReview);
  },

  /**
   * Get a single review by session + turn index.
   */
  getByTurn: (sessionId: string, turnIndex: number): TurnReview | null => {
    const row = db
      .prepare('SELECT * FROM session_turn_reviews WHERE session_id = ? AND turn_index = ?')
      .get(sessionId, turnIndex) as TurnReviewRow | undefined;
    return row ? rowToReview(row) : null;
  },

  /**
   * Delete a review by session + turn index.
   */
  delete: (sessionId: string, turnIndex: number): boolean => {
    log.debug('delete turn review', { sessionId, turnIndex });
    const result = db
      .prepare('DELETE FROM session_turn_reviews WHERE session_id = ? AND turn_index = ?')
      .run(sessionId, turnIndex);
    return result.changes > 0;
  },
};

export default turnReviewDb;
