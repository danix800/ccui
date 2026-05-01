/**
 * Context Efficiency DB — compaction_events + turn_metrics
 *
 * Provides data access for the context efficiency observability system.
 *
 * NOTE: The column `trigger_type` in compaction_events maps to the design spec's
 * `trigger` field. Renamed to avoid conflict with the SQL reserved word TRIGGER.
 */

import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

// ── Types ──────────────────────────────────────────────────────────────────

export interface CompactionEventInsert {
  sessionId: string;
  segmentIndex: number;
  triggerType: 'auto' | 'manual';
  preTokens?: number | null;
  segmentMessageCount: number;
  segmentTurnCount: number;
  segmentDurationSec: number;
  cumulativeInputTokens: number;
  cumulativeOutputTokens: number;
  cumulativeCacheReadTokens: number;
  cumulativeCacheCreationTokens: number;
  /** ISO timestamp override for backfill. Omit for real-time (uses CURRENT_TIMESTAMP). */
  timestamp?: string;
}

export interface TurnMetricInsert {
  sessionId: string;
  segmentIndex: number;
  turnIndex: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  toolCallCount: number;
  hasFileRead: boolean;
  hasAgentCall: boolean;
  /** ISO timestamp override for backfill. Omit for real-time (uses CURRENT_TIMESTAMP). */
  timestamp?: string;
}

// ── Row types (DB query results) ───────────────────────────────────────────

interface CompactionRow {
  id: number;
  session_id: string;
  segment_index: number;
  timestamp: string;
  trigger_type: string;
  pre_tokens: number | null;
  segment_message_count: number;
  segment_turn_count: number;
  segment_duration_sec: number;
  cumulative_input_tokens: number;
  cumulative_output_tokens: number;
  cumulative_cache_read_tokens: number;
  cumulative_cache_creation_tokens: number;
}

interface TurnRow {
  id: number;
  session_id: string;
  segment_index: number;
  turn_index: number;
  timestamp: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  tool_call_count: number;
  has_file_read: number;
  has_agent_call: number;
}

interface DayTrendRow {
  date: string;
  session_count: number;
  compaction_count: number;
  avg_messages_per_segment: number;
  avg_turns_per_segment: number;
  avg_segment_duration_sec: number;
  avg_input_tokens_per_turn: number;
  avg_output_tokens_per_turn: number;
  total_cache_read: number;
  total_input: number;
  avg_pre_tokens: number;
}

interface SessionOverviewRow {
  session_id: string;
  project_path: string | null;
  created_at: string;
  compaction_count: number;
  total_turns: number;
  avg_messages_per_segment: number;
  avg_input_tokens_per_turn: number;
  total_cache_read: number;
  total_input: number;
  total_duration_sec: number;
}

// ── DB Access ──────────────────────────────────────────────────────────────

export const contextEfficiencyDb = {
  /**
   * Insert a compaction event.
   */
  insertCompactionEvent(event: CompactionEventInsert): void {
    try {
      db.prepare(
        `INSERT INTO compaction_events
         (session_id, segment_index, trigger_type, pre_tokens,
          segment_message_count, segment_turn_count, segment_duration_sec,
          cumulative_input_tokens, cumulative_output_tokens,
          cumulative_cache_read_tokens, cumulative_cache_creation_tokens)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        event.sessionId,
        event.segmentIndex,
        event.triggerType,
        event.preTokens ?? null,
        event.segmentMessageCount,
        event.segmentTurnCount,
        event.segmentDurationSec,
        event.cumulativeInputTokens,
        event.cumulativeOutputTokens,
        event.cumulativeCacheReadTokens,
        event.cumulativeCacheCreationTokens
      );
    } catch (err) {
      log.error('Failed to insert compaction event', { err, sessionId: event.sessionId });
    }
  },

  /**
   * Insert a turn metric.
   */
  insertTurnMetric(metric: TurnMetricInsert): void {
    try {
      db.prepare(
        `INSERT INTO turn_metrics
         (session_id, segment_index, turn_index,
          input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens,
          tool_call_count, has_file_read, has_agent_call)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        metric.sessionId,
        metric.segmentIndex,
        metric.turnIndex,
        metric.inputTokens,
        metric.outputTokens,
        metric.cacheReadTokens,
        metric.cacheCreationTokens,
        metric.toolCallCount,
        metric.hasFileRead ? 1 : 0,
        metric.hasAgentCall ? 1 : 0
      );
    } catch (err) {
      log.error('Failed to insert turn metric', { err, sessionId: metric.sessionId });
    }
  },

  /**
   * Get daily aggregated trends for the given number of days.
   */
  getTrends(days: number): DayTrendRow[] {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    const cutoffStr = cutoff.toISOString();

    return db
      .prepare(
        `SELECT
           DATE(ce.timestamp) as date,
           COUNT(DISTINCT ce.session_id) as session_count,
           COUNT(ce.id) as compaction_count,
           AVG(ce.segment_message_count) as avg_messages_per_segment,
           AVG(ce.segment_turn_count) as avg_turns_per_segment,
           AVG(ce.segment_duration_sec) as avg_segment_duration_sec,
           COALESCE(tm_agg.avg_input, 0) as avg_input_tokens_per_turn,
           COALESCE(tm_agg.avg_output, 0) as avg_output_tokens_per_turn,
           COALESCE(tm_agg.total_cache_read, 0) as total_cache_read,
           COALESCE(tm_agg.total_input, 0) as total_input,
           AVG(ce.pre_tokens) as avg_pre_tokens
         FROM compaction_events ce
         LEFT JOIN (
           SELECT DATE(timestamp) as date,
                  AVG(input_tokens + cache_read_tokens + cache_creation_tokens) as avg_input,
                  AVG(output_tokens) as avg_output,
                  SUM(cache_read_tokens) as total_cache_read,
                  SUM(input_tokens + cache_read_tokens + cache_creation_tokens) as total_input
           FROM turn_metrics
           WHERE timestamp >= ?
           GROUP BY DATE(timestamp)
         ) tm_agg ON DATE(ce.timestamp) = tm_agg.date
         WHERE ce.timestamp >= ? AND ce.segment_turn_count > 0
         GROUP BY DATE(ce.timestamp)
         ORDER BY date ASC`
      )
      .all(cutoffStr, cutoffStr) as DayTrendRow[];
  },

  /**
   * Get per-session overview, sorted by compaction frequency.
   */
  getSessions(days: number, limit: number): SessionOverviewRow[] {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    const cutoffStr = cutoff.toISOString();

    return db
      .prepare(
        `SELECT
           ce.session_id,
           a.project_path,
           a.created_at,
           COUNT(ce.id) as compaction_count,
           COALESCE(tm_agg.total_turns, 0) as total_turns,
           AVG(ce.segment_message_count) as avg_messages_per_segment,
           COALESCE(tm_agg.avg_input, 0) as avg_input_tokens_per_turn,
           COALESCE(tm_agg.total_cache_read, 0) as total_cache_read,
           COALESCE(tm_agg.total_input, 0) as total_input,
           COALESCE(SUM(ce.segment_duration_sec), 0) as total_duration_sec
         FROM compaction_events ce
         LEFT JOIN app_sessions a ON ce.session_id = a.app_session_id
         LEFT JOIN (
           SELECT session_id,
                  COUNT(*) as total_turns,
                  AVG(input_tokens + cache_read_tokens + cache_creation_tokens) as avg_input,
                  SUM(cache_read_tokens) as total_cache_read,
                  SUM(input_tokens + cache_read_tokens + cache_creation_tokens) as total_input
           FROM turn_metrics
           WHERE timestamp >= ?
           GROUP BY session_id
         ) tm_agg ON ce.session_id = tm_agg.session_id
         WHERE ce.timestamp >= ? AND ce.segment_turn_count > 0
         GROUP BY ce.session_id
         ORDER BY compaction_count DESC
         LIMIT ?`
      )
      .all(cutoffStr, cutoffStr, limit) as SessionOverviewRow[];
  },

  /**
   * Get segment-level detail for a specific session.
   */
  getSegments(sessionId: string): { compactions: CompactionRow[]; turns: TurnRow[] } {
    const compactions = db
      .prepare(
        `SELECT * FROM compaction_events
         WHERE session_id = ? AND segment_turn_count > 0
         ORDER BY segment_index ASC`
      )
      .all(sessionId) as CompactionRow[];

    const turns = db
      .prepare(
        `SELECT * FROM turn_metrics
         WHERE session_id = ?
         ORDER BY turn_index ASC`
      )
      .all(sessionId) as TurnRow[];

    return { compactions, turns };
  },

  /**
   * Get the maximum turn_index and segment_index for a session.
   * Used by context-tracking to resume indices after server restart.
   */
  getSessionMaxIndices(sessionId: string): { maxTurnIndex: number; maxSegmentIndex: number } {
    try {
      const turnRow = db
        .prepare('SELECT MAX(turn_index) as max_idx FROM turn_metrics WHERE session_id = ?')
        .get(sessionId) as { max_idx: number | null } | undefined;

      const segRow = db
        .prepare('SELECT MAX(segment_index) as max_idx FROM compaction_events WHERE session_id = ?')
        .get(sessionId) as { max_idx: number | null } | undefined;

      return {
        maxTurnIndex: turnRow?.max_idx ?? -1,
        maxSegmentIndex: segRow?.max_idx ?? -1,
      };
    } catch (err) {
      // Tables may not exist yet (pre-migration or test environment); start from 0.
      log.debug('getSessionMaxIndices: tables not ready, starting from 0', { sessionId, err });
      return { maxTurnIndex: -1, maxSegmentIndex: -1 };
    }
  },

  /**
   * Delete metrics for a session (called on session archive/delete).
   */
  deleteSession(sessionId: string): void {
    db.prepare('DELETE FROM compaction_events WHERE session_id = ?').run(sessionId);
    db.prepare('DELETE FROM turn_metrics WHERE session_id = ?').run(sessionId);
  },

  /**
   * Batch insert compaction events (for backfill script).
   */
  insertCompactionEventBatch(events: CompactionEventInsert[]): void {
    const stmt = db.prepare(
      `INSERT OR IGNORE INTO compaction_events
       (session_id, segment_index, timestamp, trigger_type, pre_tokens,
        segment_message_count, segment_turn_count, segment_duration_sec,
        cumulative_input_tokens, cumulative_output_tokens,
        cumulative_cache_read_tokens, cumulative_cache_creation_tokens)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertMany = db.transaction((items: CompactionEventInsert[]) => {
      for (const e of items) {
        stmt.run(
          e.sessionId,
          e.segmentIndex,
          e.timestamp ?? new Date().toISOString(),
          e.triggerType,
          e.preTokens ?? null,
          e.segmentMessageCount,
          e.segmentTurnCount,
          e.segmentDurationSec,
          e.cumulativeInputTokens,
          e.cumulativeOutputTokens,
          e.cumulativeCacheReadTokens,
          e.cumulativeCacheCreationTokens
        );
      }
    });
    insertMany(events);
  },

  /**
   * Batch insert turn metrics (for backfill script).
   */
  insertTurnMetricBatch(metrics: TurnMetricInsert[]): void {
    const stmt = db.prepare(
      `INSERT OR IGNORE INTO turn_metrics
       (session_id, segment_index, turn_index, timestamp,
        input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens,
        tool_call_count, has_file_read, has_agent_call)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertMany = db.transaction((items: TurnMetricInsert[]) => {
      for (const m of items) {
        stmt.run(
          m.sessionId,
          m.segmentIndex,
          m.turnIndex,
          m.timestamp ?? new Date().toISOString(),
          m.inputTokens,
          m.outputTokens,
          m.cacheReadTokens,
          m.cacheCreationTokens,
          m.toolCallCount,
          m.hasFileRead ? 1 : 0,
          m.hasAgentCall ? 1 : 0
        );
      }
    });
    insertMany(metrics);
  },
};
