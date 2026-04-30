/**
 * Action Usage Statistics API
 *
 * Tracks ccui_action facade call frequency. The MCP server posts
 * accumulated counts periodically; this endpoint persists them and
 * serves top-N rankings for dynamic docstring generation.
 */

import express from 'express';

import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, NextFunction, Router } from 'express';

const log = createLogger(import.meta.url);

interface ActionUsageDependencies {
  localhostOnly: (req: Request, res: Response, next: NextFunction) => void;
}

export default function createActionUsageRouter(dependencies: ActionUsageDependencies): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();

  // POST /api/internal/action-usage/record
  // Body: { action: string, count?: number, error?: boolean }
  //    or: { batch: [{ action: string, count: number }] }
  router.post('/action-usage/record', localhostOnly, (req: Request, res: Response) => {
    try {
      const {
        action,
        count,
        error: isError,
        batch,
      } = req.body as {
        action?: string;
        count?: number;
        error?: boolean;
        batch?: Array<{ action: string; count: number }>;
      };

      const upsert = db.prepare(`
        INSERT INTO action_usage (action_name, date, call_count, error_count)
        VALUES (?, date('now'), ?, ?)
        ON CONFLICT(action_name, date) DO UPDATE SET
          call_count = call_count + excluded.call_count,
          error_count = error_count + excluded.error_count
      `);

      if (batch && Array.isArray(batch)) {
        // Batch mode: multiple actions in one request
        const tx = db.transaction(() => {
          for (const item of batch) {
            if (item.action && item.count > 0) {
              upsert.run(item.action, item.count, 0);
            }
          }
        });
        tx();
        res.json({ ok: true, recorded: batch.length });
      } else if (action) {
        // Single action mode
        const callCount = count ?? 1;
        const errorCount = isError ? 1 : 0;
        upsert.run(action, callCount, errorCount);
        res.json({ ok: true, action, count: callCount });
      } else {
        res.status(400).json({ error: 'Missing "action" or "batch" field' });
      }
    } catch (err: unknown) {
      log.error('Failed to record action usage', { err });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // GET /api/internal/action-usage/top?n=15&days=30
  // Returns top-N actions sorted by total call_count within the last N days.
  router.get('/action-usage/top', localhostOnly, (req: Request, res: Response) => {
    try {
      const n = Math.min(Math.max(parseInt(req.query.n as string) || 15, 1), 100);
      const days = Math.min(Math.max(parseInt(req.query.days as string) || 30, 1), 365);

      const rows = db
        .prepare(
          `
        SELECT action_name, SUM(call_count) as total_calls
        FROM action_usage
        WHERE date >= date('now', '-' || ? || ' days')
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

  return router;
}
