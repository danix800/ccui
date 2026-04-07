import express from 'express';

import { appSessionDb } from '@server/database/app-sessions';
import { tokenUsageDb } from '@server/database/token-usage';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router } from 'express';

interface TokenUsageDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

export default function createTokenUsageRouter(dependencies: TokenUsageDependencies): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();

  const log = createLogger(import.meta.url);

  // GET /api/internal/token-usage/summary
  // Returns aggregated token usage from app_sessions (live sessions only)
  router.get('/token-usage/summary', localhostOnly, (req: Request, res: Response) => {
    try {
      const projectPath = req.query.projectPath as string | undefined;
      const summary = appSessionDb.getTokenUsageSummary(projectPath);

      // Build byModel from app_sessions
      interface ModelRow {
        model: string | null;
        tokens: number;
        costUsd: number;
        sessions: number;
      }
      const modelRows = appSessionDb.getTokenUsageByModel(projectPath);
      const byModel: Record<string, { tokens: number; costUsd: number; sessions: number }> = {};
      for (const row of modelRows as ModelRow[]) {
        if (row.model) {
          byModel[row.model] = { tokens: row.tokens, costUsd: row.costUsd, sessions: row.sessions };
        }
      }

      // Build byProject (only when no projectPath filter)
      let byProject;
      if (!projectPath) {
        byProject = appSessionDb.getTokenUsageByProject();
      }

      res.json({
        ...summary,
        byModel,
        byProject,
      });
    } catch (err: unknown) {
      log.error('Failed to get token usage summary:', { err });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // GET /api/internal/token-usage/history
  // Returns permanent historical data from token_usage_daily
  router.get('/token-usage/history', localhostOnly, (req: Request, res: Response) => {
    try {
      const from = req.query.from as string | undefined;
      const to = req.query.to as string | undefined;
      const projectPath = req.query.projectPath as string | undefined;
      const groupBy = (req.query.groupBy as 'day' | 'month') || 'day';

      const history = tokenUsageDb.getHistory({ from, to, projectPath, groupBy });
      res.json(history);
    } catch (err: unknown) {
      log.error('Failed to get token usage history:', { err });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  return router;
}
