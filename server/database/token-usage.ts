/**
 * Token Usage Daily — permanent usage statistics
 *
 * This table is APPEND-ONLY (incremental). Rows are never deleted
 * by session or project removal, ensuring lifetime cost tracking.
 */

import { db } from '@server/database/connection';

export interface TokenUsageDelta {
  model: string;
  projectPath: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  totalTokens: number;
  costUsd: number;
}

export interface TokenUsageHistoryQuery {
  from?: string; // YYYY-MM-DD
  to?: string; // YYYY-MM-DD
  projectPath?: string;
  groupBy?: 'day' | 'month';
}

export interface TokenUsageTimelineEntry {
  date: string;
  totalTokens: number;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  requestCount: number;
}

export interface TokenUsageModelSummary {
  tokens: number;
  costUsd: number;
}

export interface TokenUsageProjectSummary {
  projectPath: string;
  totalCostUsd: number;
  totalTokens: number;
}

export interface TokenUsageHistoryResult {
  from?: string;
  to: string;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheReadTokens: number;
  totalCacheCreationTokens: number;
  totalTokens: number;
  totalCostUsd: number;
  totalRequests: number;
  byModel: Record<string, TokenUsageModelSummary>;
  byProject: TokenUsageProjectSummary[];
  timeline: TokenUsageTimelineEntry[];
}

interface SumRow {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheReadTokens: number;
  totalCacheCreationTokens: number;
  totalTokens: number;
  totalCostUsd: number;
  totalRequests: number;
}

interface ModelRow {
  model: string;
  tokens: number;
  costUsd: number;
}

interface ProjectRow {
  project_path: string;
  totalTokens: number;
  totalCostUsd: number;
}

interface TimelineRow {
  date: string;
  totalTokens: number;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  requestCount: number;
}

const tokenUsageDb = {
  /**
   * Record a delta (incremental token usage) for today.
   * Uses UPSERT to atomically add to the daily aggregate.
   */
  recordDelta(delta: TokenUsageDelta): void {
    const stmt = db.prepare(`
      INSERT INTO token_usage_daily (date, model, project_path, input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens, total_tokens, cost_usd, request_count)
      VALUES (date('now'), ?, ?, ?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT(date, model, project_path) DO UPDATE SET
        input_tokens = input_tokens + excluded.input_tokens,
        output_tokens = output_tokens + excluded.output_tokens,
        cache_read_tokens = cache_read_tokens + excluded.cache_read_tokens,
        cache_creation_tokens = cache_creation_tokens + excluded.cache_creation_tokens,
        total_tokens = total_tokens + excluded.total_tokens,
        cost_usd = cost_usd + excluded.cost_usd,
        request_count = request_count + 1
    `);

    stmt.run(
      delta.model,
      delta.projectPath,
      delta.inputTokens,
      delta.outputTokens,
      delta.cacheReadTokens,
      delta.cacheCreationTokens,
      delta.totalTokens,
      delta.costUsd
    );
  },

  /**
   * Query historical token usage with flexible date range and grouping.
   */
  getHistory(query: TokenUsageHistoryQuery = {}): TokenUsageHistoryResult {
    const today = new Date().toISOString().slice(0, 10);
    const from = query.from; // undefined = no lower bound (show all history)
    const to = query.to || today;
    const groupBy = query.groupBy || 'day';

    const whereClauses = ['date <= ?'];
    const params: (string | number)[] = [to];

    if (from) {
      whereClauses.push('date >= ?');
      params.push(from);
    }

    if (query.projectPath) {
      whereClauses.push('project_path = ?');
      params.push(query.projectPath);
    }

    const whereSQL = whereClauses.join(' AND ');

    // Totals
    const sumRow = db
      .prepare(
        `
      SELECT
        COALESCE(SUM(input_tokens), 0) AS totalInputTokens,
        COALESCE(SUM(output_tokens), 0) AS totalOutputTokens,
        COALESCE(SUM(cache_read_tokens), 0) AS totalCacheReadTokens,
        COALESCE(SUM(cache_creation_tokens), 0) AS totalCacheCreationTokens,
        COALESCE(SUM(total_tokens), 0) AS totalTokens,
        COALESCE(SUM(cost_usd), 0) AS totalCostUsd,
        COALESCE(SUM(request_count), 0) AS totalRequests
      FROM token_usage_daily WHERE ${whereSQL}
    `
      )
      .get(...params) as SumRow;

    // By model
    const modelRows = db
      .prepare(
        `
      SELECT model, SUM(total_tokens) AS tokens, SUM(cost_usd) AS costUsd
      FROM token_usage_daily WHERE ${whereSQL}
      GROUP BY model ORDER BY costUsd DESC
    `
      )
      .all(...params) as ModelRow[];

    const byModel: Record<string, TokenUsageModelSummary> = {};
    for (const row of modelRows) {
      byModel[row.model] = { tokens: row.tokens, costUsd: row.costUsd };
    }

    // By project
    const projectRows = db
      .prepare(
        `
      SELECT project_path, SUM(total_tokens) AS totalTokens, SUM(cost_usd) AS totalCostUsd
      FROM token_usage_daily WHERE ${whereSQL}
      GROUP BY project_path ORDER BY totalCostUsd DESC
    `
      )
      .all(...params) as ProjectRow[];

    const byProject: TokenUsageProjectSummary[] = projectRows.map((row) => ({
      projectPath: row.project_path,
      totalCostUsd: row.totalCostUsd,
      totalTokens: row.totalTokens,
    }));

    // Timeline
    const dateExpr = groupBy === 'month' ? "strftime('%Y-%m', date)" : 'date';

    const timelineRows = db
      .prepare(
        `
      SELECT ${dateExpr} AS date,
        SUM(total_tokens) AS totalTokens,
        SUM(cost_usd) AS costUsd,
        SUM(input_tokens) AS inputTokens,
        SUM(output_tokens) AS outputTokens,
        SUM(cache_read_tokens) AS cacheReadTokens,
        SUM(cache_creation_tokens) AS cacheCreationTokens,
        SUM(request_count) AS requestCount
      FROM token_usage_daily WHERE ${whereSQL}
      GROUP BY ${dateExpr} ORDER BY date
    `
      )
      .all(...params) as TimelineRow[];

    const timeline: TokenUsageTimelineEntry[] = timelineRows.map((row) => ({
      date: row.date,
      totalTokens: row.totalTokens,
      costUsd: row.costUsd,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      cacheReadTokens: row.cacheReadTokens,
      cacheCreationTokens: row.cacheCreationTokens,
      requestCount: row.requestCount,
    }));

    return {
      from,
      to,
      totalInputTokens: sumRow.totalInputTokens,
      totalOutputTokens: sumRow.totalOutputTokens,
      totalCacheReadTokens: sumRow.totalCacheReadTokens,
      totalCacheCreationTokens: sumRow.totalCacheCreationTokens,
      totalTokens: sumRow.totalTokens,
      totalCostUsd: sumRow.totalCostUsd,
      totalRequests: sumRow.totalRequests,
      byModel,
      byProject,
      timeline,
    };
  },
};

export { tokenUsageDb };
