/**
 * Action Usage Statistics API
 *
 * Tracks ccui_action facade calls with per-call granularity.
 * The MCP server posts individual call records (with response bytes, error info);
 * this endpoint persists them and serves top-N rankings + detailed stats.
 */

import express from 'express';

import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, NextFunction, Router } from 'express';

const log = createLogger(import.meta.url);

interface ActionUsageDependencies {
  localhostOnly: (req: Request, res: Response, next: NextFunction) => void;
}

interface CallRecord {
  action: string;
  bytes?: number;
  error?: boolean;
  error_message?: string;
  created_at?: string; // ISO timestamp for historical imports; defaults to now
}

export default function createActionUsageRouter(dependencies: ActionUsageDependencies): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();

  // POST /api/internal/action-usage/record
  // Body: single { action, bytes?, error?, error_message? }
  //    or batch { batch: [{ action, bytes?, error?, error_message? }] }
  router.post('/action-usage/record', localhostOnly, (req: Request, res: Response) => {
    try {
      const {
        action,
        bytes,
        error: isError,
        error_message,
        created_at,
        batch,
      } = req.body as CallRecord & {
        batch?: CallRecord[];
      };

      const insert = db.prepare(`
        INSERT INTO action_call_log (action_name, response_bytes, is_error, error_message, created_at)
        VALUES (?, ?, ?, ?, COALESCE(?, datetime('now')))
      `);

      if (batch && Array.isArray(batch)) {
        const tx = db.transaction(() => {
          for (const item of batch) {
            if (item.action) {
              insert.run(
                item.action,
                item.bytes ?? 0,
                item.error ? 1 : 0,
                item.error_message ?? null,
                item.created_at ?? null
              );
            }
          }
        });
        tx();
        res.json({ ok: true, recorded: batch.length });
      } else if (action) {
        insert.run(action, bytes ?? 0, isError ? 1 : 0, error_message ?? null, created_at ?? null);
        res.json({ ok: true, action });
      } else {
        res.status(400).json({ error: 'Missing "action" or "batch" field' });
      }
    } catch (err: unknown) {
      log.error('Failed to record action usage', { err });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // GET /api/internal/action-usage/top?n=15&days=30
  // Returns top-N actions sorted by total calls within the last N days.
  router.get('/action-usage/top', localhostOnly, (req: Request, res: Response) => {
    try {
      const n = Math.min(Math.max(parseInt(req.query.n as string) || 15, 1), 100);
      const days = Math.min(Math.max(parseInt(req.query.days as string) || 30, 1), 365);

      const rows = db
        .prepare(
          `
        SELECT action_name, COUNT(*) as total_calls
        FROM action_call_log
        WHERE created_at >= datetime('now', '-' || ? || ' days')
        GROUP BY action_name
        ORDER BY total_calls DESC
        LIMIT ?
      `
        )
        .all(days, n) as Array<{ action_name: string; total_calls: number }>;

      res.json({
        actions: rows.map((r) => ({ name: r.action_name, count: r.total_calls })),
        n,
        days,
      });
    } catch (err: unknown) {
      log.error('Failed to get top action usage', { err });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // GET /api/internal/action-usage/stats?days=30
  // Returns per-action statistics (call count, error rate, byte percentiles).
  router.get('/action-usage/stats', localhostOnly, (req: Request, res: Response) => {
    try {
      const days = Math.min(Math.max(parseInt(req.query.days as string) || 30, 1), 365);

      const rows = db
        .prepare(
          `
        SELECT action_name, response_bytes, is_error
        FROM action_call_log
        WHERE created_at >= datetime('now', '-' || ? || ' days')
      `
        )
        .all(days) as Array<{ action_name: string; response_bytes: number; is_error: number }>;

      // Group by action
      const grouped = new Map<string, { bytes: number[]; errors: number }>();
      for (const row of rows) {
        let entry = grouped.get(row.action_name);
        if (!entry) {
          entry = { bytes: [], errors: 0 };
          grouped.set(row.action_name, entry);
        }
        entry.bytes.push(row.response_bytes);
        if (row.is_error) entry.errors++;
      }

      // Compute stats per action
      const stats = Array.from(grouped.entries()).map(([action, { bytes, errors }]) => {
        bytes.sort((a, b) => a - b);
        const callCount = bytes.length;
        const totalBytes = bytes.reduce((s, v) => s + v, 0);
        const avgBytes = Math.round(totalBytes / callCount);
        const medianBytes = bytes[Math.floor(callCount / 2)] ?? 0;
        const p90Bytes = bytes[Math.floor(callCount * 0.9)] ?? 0;
        const maxBytes = bytes[callCount - 1] ?? 0;

        return {
          action,
          callCount,
          errorCount: errors,
          errorRate: callCount > 0 ? errors / callCount : 0,
          avgBytes,
          medianBytes,
          p90Bytes,
          maxBytes,
          totalBytes,
        };
      });

      // Sort by totalBytes descending (consistent with raw MCP tools tab)
      stats.sort((a, b) => b.totalBytes - a.totalBytes);

      res.json({
        stats,
        meta: { totalCalls: rows.length, days },
      });
    } catch (err: unknown) {
      log.error('Failed to get action usage stats', { err });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  return router;
}
