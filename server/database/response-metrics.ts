/**
 * Response Metrics — per-query timing data (TTFT, TPS, latency)
 *
 * Records timing metrics for each top-level message query:
 * - TTFT: time to first token (ms)
 * - TPS: tokens per second (output tokens / streaming duration)
 * - Total latency (ms)
 */

import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface ResponseMetricRecord {
  sessionId: string;
  model: string;
  ttftMs: number;
  tps: number;
  totalLatencyMs: number;
  outputTokens: number;
  inputTokens: number;
}

export interface ResponseMetricRow {
  id: number;
  session_id: string;
  model: string;
  ttft_ms: number;
  tps: number;
  total_latency_ms: number;
  output_tokens: number;
  input_tokens: number;
  created_at: string;
}

export interface ResponseMetricsSummary {
  totalQueries: number;
  avgTtftMs: number;
  avgTps: number;
  avgLatencyMs: number;
  p95TtftMs: number;
  byModel: Record<string, { avgTtftMs: number; avgTps: number; count: number }>;
}

export interface ResponseMetricsQuery {
  sessionId?: string;
  model?: string;
  from?: string; // ISO date
  to?: string; // ISO date
  limit?: number;
}

export interface ResponseMetricsTimelinePoint {
  date: string; // YYYY-MM-DD
  avgTtftMs: number;
  avgTps: number;
  avgLatencyMs: number;
  count: number;
}

const responseMetricsDb = {
  /**
   * Record a single response metric entry.
   */
  record(metric: ResponseMetricRecord): void {
    try {
      const stmt = db.prepare(`
        INSERT INTO response_metrics (session_id, model, ttft_ms, tps, total_latency_ms, output_tokens, input_tokens)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      stmt.run(
        metric.sessionId,
        metric.model,
        metric.ttftMs,
        metric.tps,
        metric.totalLatencyMs,
        metric.outputTokens,
        metric.inputTokens
      );
      log.debug('Recorded response metric', {
        session: metric.sessionId.slice(0, 12),
        ttft: metric.ttftMs,
        tps: metric.tps,
      });
    } catch (err) {
      log.error('Failed to record response metric', {
        err: err instanceof Error ? err : new Error(String(err)),
      });
    }
  },

  /**
   * Get recent response metrics with optional filters.
   */
  getRecent(query: ResponseMetricsQuery = {}): ResponseMetricRow[] {
    const whereClauses: string[] = [];
    const params: (string | number)[] = [];

    if (query.sessionId) {
      whereClauses.push('session_id = ?');
      params.push(query.sessionId);
    }
    if (query.model) {
      whereClauses.push('model = ?');
      params.push(query.model);
    }
    if (query.from) {
      whereClauses.push('created_at >= ?');
      params.push(query.from);
    }
    if (query.to) {
      whereClauses.push("created_at < date(?, '+1 day')");
      params.push(query.to);
    }

    const whereSQL = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const limit = query.limit || 100;

    return db
      .prepare(`SELECT * FROM response_metrics ${whereSQL} ORDER BY created_at DESC LIMIT ?`)
      .all(...params, limit) as ResponseMetricRow[];
  },

  /**
   * Get summary statistics, including P95 TTFT computed at query time.
   */
  getSummary(query: ResponseMetricsQuery = {}): ResponseMetricsSummary {
    const whereClauses: string[] = [];
    const params: (string | number)[] = [];

    if (query.sessionId) {
      whereClauses.push('session_id = ?');
      params.push(query.sessionId);
    }
    if (query.model) {
      whereClauses.push('model = ?');
      params.push(query.model);
    }
    if (query.from) {
      whereClauses.push('created_at >= ?');
      params.push(query.from);
    }
    if (query.to) {
      whereClauses.push("created_at < date(?, '+1 day')");
      params.push(query.to);
    }

    const whereSQL = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    // Aggregate stats
    const stats = db
      .prepare(
        `SELECT
          COUNT(*) as totalQueries,
          COALESCE(AVG(ttft_ms), 0) as avgTtftMs,
          COALESCE(AVG(tps), 0) as avgTps,
          COALESCE(AVG(total_latency_ms), 0) as avgLatencyMs
        FROM response_metrics ${whereSQL}`
      )
      .get(...params) as {
      totalQueries: number;
      avgTtftMs: number;
      avgTps: number;
      avgLatencyMs: number;
    };

    // P95 TTFT: 2-pass — count first, then fetch the single P95 row via OFFSET
    let p95TtftMs = 0;
    if (stats.totalQueries > 0) {
      const p95Offset = Math.ceil(stats.totalQueries * 0.95) - 1;
      const p95Row = db
        .prepare(
          `SELECT ttft_ms FROM response_metrics ${whereSQL} ORDER BY ttft_ms ASC LIMIT 1 OFFSET ?`
        )
        .get(...params, Math.max(0, p95Offset)) as { ttft_ms: number } | undefined;
      if (p95Row) {
        p95TtftMs = p95Row.ttft_ms;
      }
    }

    // By model breakdown
    const modelRows = db
      .prepare(
        `SELECT model, AVG(ttft_ms) as avgTtftMs, AVG(tps) as avgTps, COUNT(*) as count
        FROM response_metrics ${whereSQL}
        GROUP BY model ORDER BY count DESC`
      )
      .all(...params) as Array<{ model: string; avgTtftMs: number; avgTps: number; count: number }>;

    const byModel: Record<string, { avgTtftMs: number; avgTps: number; count: number }> = {};
    for (const row of modelRows) {
      byModel[row.model] = {
        avgTtftMs: row.avgTtftMs,
        avgTps: row.avgTps,
        count: row.count,
      };
    }

    return {
      totalQueries: stats.totalQueries,
      avgTtftMs: stats.avgTtftMs,
      avgTps: stats.avgTps,
      avgLatencyMs: stats.avgLatencyMs,
      p95TtftMs,
      byModel,
    };
  },

  /**
   * Get the last metric for a specific session (used for inline display).
   */
  getLastForSession(sessionId: string): ResponseMetricRow | null {
    const row = db
      .prepare(
        `SELECT * FROM response_metrics WHERE session_id = ? ORDER BY created_at DESC LIMIT 1`
      )
      .get(sessionId) as ResponseMetricRow | undefined;
    return row || null;
  },

  /**
   * Get the sum of recorded token deltas for a session.
   * Used as a fallback baseline when in-memory cumulative counters are lost (e.g. server restart).
   */
  getCumulativeTokens(sessionId: string): { outputTokens: number; inputTokens: number } {
    const row = db
      .prepare(
        `SELECT COALESCE(SUM(output_tokens), 0) as outputTokens, COALESCE(SUM(input_tokens), 0) as inputTokens
         FROM response_metrics WHERE session_id = ?`
      )
      .get(sessionId) as { outputTokens: number; inputTokens: number };
    return row;
  },

  /**
   * Get all metrics for a session ordered chronologically (for message enrichment on load).
   */
  getAllForSession(sessionId: string): ResponseMetricRow[] {
    return db
      .prepare(`SELECT * FROM response_metrics WHERE session_id = ? ORDER BY created_at ASC`)
      .all(sessionId) as ResponseMetricRow[];
  },

  /**
   * Get daily-aggregated timeline data for trend charts.
   */
  getTimeline(query: ResponseMetricsQuery = {}): ResponseMetricsTimelinePoint[] {
    const whereClauses: string[] = [];
    const params: (string | number)[] = [];

    if (query.sessionId) {
      whereClauses.push('session_id = ?');
      params.push(query.sessionId);
    }
    if (query.model) {
      whereClauses.push('model = ?');
      params.push(query.model);
    }
    if (query.from) {
      whereClauses.push('created_at >= ?');
      params.push(query.from);
    }
    if (query.to) {
      whereClauses.push("created_at < date(?, '+1 day')");
      params.push(query.to);
    }

    const whereSQL = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    return db
      .prepare(
        `SELECT
          date(created_at) as date,
          AVG(ttft_ms) as avgTtftMs,
          AVG(tps) as avgTps,
          AVG(total_latency_ms) as avgLatencyMs,
          COUNT(*) as count
        FROM response_metrics ${whereSQL}
        GROUP BY date(created_at)
        ORDER BY date ASC`
      )
      .all(...params) as ResponseMetricsTimelinePoint[];
  },
};

export { responseMetricsDb };
