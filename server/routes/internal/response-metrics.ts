import express from 'express';

import { responseMetricsDb } from '@server/database/response-metrics';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router } from 'express';

interface ResponseMetricsDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

export default function createResponseMetricsRouter(
  dependencies: ResponseMetricsDependencies
): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();

  const log = createLogger(import.meta.url);

  // GET /api/internal/response-metrics/recent
  // Returns recent response metrics with optional filters
  router.get('/response-metrics/recent', localhostOnly, (req: Request, res: Response) => {
    try {
      const sessionId = req.query.sessionId as string | undefined;
      const model = req.query.model as string | undefined;
      const from = req.query.from as string | undefined;
      const to = req.query.to as string | undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : undefined;

      const metrics = responseMetricsDb.getRecent({ sessionId, model, from, to, limit });
      res.json({ metrics });
    } catch (err: unknown) {
      log.error('Failed to get recent response metrics:', { err });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // GET /api/internal/response-metrics/summary
  // Returns aggregated summary statistics (avg TTFT, TPS, P95 TTFT, by-model breakdown)
  router.get('/response-metrics/summary', localhostOnly, (req: Request, res: Response) => {
    try {
      const sessionId = req.query.sessionId as string | undefined;
      const model = req.query.model as string | undefined;
      const from = req.query.from as string | undefined;
      const to = req.query.to as string | undefined;

      const summary = responseMetricsDb.getSummary({ sessionId, model, from, to });
      res.json(summary);
    } catch (err: unknown) {
      log.error('Failed to get response metrics summary:', { err });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // GET /api/internal/response-metrics/session/:sessionId
  // Returns all metrics for a specific session (chronological order, for message enrichment)
  router.get(
    '/response-metrics/session/:sessionId',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const { sessionId } = req.params;
        const metrics = responseMetricsDb.getAllForSession(sessionId);
        res.json({ metrics });
      } catch (err: unknown) {
        log.error('Failed to get session response metrics:', { err });
        res.status(500).json({ error: (err as Error).message });
      }
    }
  );

  // GET /api/internal/response-metrics/timeline
  // Returns daily-aggregated metrics for trend charts
  router.get('/response-metrics/timeline', localhostOnly, (req: Request, res: Response) => {
    try {
      const sessionId = req.query.sessionId as string | undefined;
      const model = req.query.model as string | undefined;
      const from = req.query.from as string | undefined;
      const to = req.query.to as string | undefined;

      const timeline = responseMetricsDb.getTimeline({ sessionId, model, from, to });
      res.json({ timeline });
    } catch (err: unknown) {
      log.error('Failed to get response metrics timeline:', { err });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  return router;
}
