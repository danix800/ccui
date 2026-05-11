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

    // Aggregate stats (use trimmed AVG for TPS, excluding outliers > 2000 tok/s)
    const stats = db
      .prepare(
        `SELECT
          COUNT(*) as totalQueries,
          COALESCE(AVG(ttft_ms), 0) as avgTtftMs,
          COALESCE(AVG(total_latency_ms), 0) as avgLatencyMs
        FROM response_metrics ${whereSQL}`
      )
      .get(...params) as {
      totalQueries: number;
      avgTtftMs: number;
      avgLatencyMs: number;
    };

    // Median TPS: use OFFSET approach (same pattern as P95 TTFT)
    let medianTps = 0;
    if (stats.totalQueries > 0) {
      const tpsWhereSQL = whereSQL
        ? `${whereSQL} AND tps > 0 AND tps <= 2000`
        : 'WHERE tps > 0 AND tps <= 2000';
      const tpsCount = (
        db
          .prepare(`SELECT COUNT(*) as cnt FROM response_metrics ${tpsWhereSQL}`)
          .get(...params) as { cnt: number }
      ).cnt;
      if (tpsCount > 0) {
        const medianOffset = Math.floor(tpsCount / 2);
        const medianRow = db
          .prepare(
            `SELECT tps FROM response_metrics ${tpsWhereSQL} ORDER BY tps ASC LIMIT 1 OFFSET ?`
          )
          .get(...params, medianOffset) as { tps: number } | undefined;
        if (medianRow) {
          medianTps = medianRow.tps;
        }
      }
    }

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

    // By model breakdown (trimmed mean for TPS: exclude tps=0 and outliers > 2000)
    const tpsModelWhereSQL =
      whereClauses.length > 0
        ? `WHERE ${whereClauses.join(' AND ')} AND tps > 0 AND tps <= 2000`
        : 'WHERE tps > 0 AND tps <= 2000';
    const modelRows = db
      .prepare(
        `SELECT model, AVG(ttft_ms) as avgTtftMs, COUNT(*) as count
        FROM response_metrics ${whereSQL}
        GROUP BY model ORDER BY count DESC`
      )
      .all(...params) as Array<{ model: string; avgTtftMs: number; count: number }>;

    const modelTpsRows = db
      .prepare(
        `SELECT model, AVG(tps) as avgTps
        FROM response_metrics ${tpsModelWhereSQL}
        GROUP BY model`
      )
      .all(...params) as Array<{ model: string; avgTps: number }>;

    const modelTpsMap = new Map(modelTpsRows.map((r) => [r.model, r.avgTps]));
    const byModel: Record<string, { avgTtftMs: number; avgTps: number; count: number }> = {};
    for (const row of modelRows) {
      byModel[row.model] = {
        avgTtftMs: row.avgTtftMs,
        avgTps: modelTpsMap.get(row.model) || 0,
        count: row.count,
      };
    }

    return {
      totalQueries: stats.totalQueries,
      avgTtftMs: stats.avgTtftMs,
      avgTps: medianTps,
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

    // For timeline, use trimmed mean for TPS (exclude outliers > 2000 and zeros)
    const tpsTimelineWhere =
      whereClauses.length > 0
        ? `WHERE ${whereClauses.join(' AND ')} AND tps > 0 AND tps <= 2000`
        : 'WHERE tps > 0 AND tps <= 2000';

    // Main timeline (TTFT + latency from all rows, count from all rows)
    const timelineRows = db
      .prepare(
        `SELECT
          date(created_at) as date,
          AVG(ttft_ms) as avgTtftMs,
          AVG(total_latency_ms) as avgLatencyMs,
          COUNT(*) as count
        FROM response_metrics ${whereSQL}
        GROUP BY date(created_at)
        ORDER BY date ASC`
      )
      .all(...params) as Array<{
      date: string;
      avgTtftMs: number;
      avgLatencyMs: number;
      count: number;
    }>;

    // TPS per day (trimmed)
    const tpsTimelineRows = db
      .prepare(
        `SELECT
          date(created_at) as date,
          AVG(tps) as avgTps
        FROM response_metrics ${tpsTimelineWhere}
        GROUP BY date(created_at)`
      )
      .all(...params) as Array<{ date: string; avgTps: number }>;

    const tpsByDate = new Map(tpsTimelineRows.map((r) => [r.date, r.avgTps]));

    return timelineRows.map((row) => ({
      date: row.date,
      avgTtftMs: row.avgTtftMs,
      avgTps: tpsByDate.get(row.date) || 0,
      avgLatencyMs: row.avgLatencyMs,
      count: row.count,
    }));
  },
};

export { responseMetricsDb };
