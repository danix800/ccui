import express from 'express';

import { responseMetricsDb } from '@server/database/response-metrics';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router } from 'express';

interface ResponseMetricsDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

/** Validates an ISO date string (YYYY-MM-DD format). */
function isValidDateParam(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value));
}

/** Validates and extracts common query parameters, returning an error message or null. */
function validateQueryParams(req: Request): string | null {
  const { from, to, limit } = req.query;
  if (from && !isValidDateParam(from as string)) {
    return 'Invalid "from" parameter: expected YYYY-MM-DD format';
  }
  if (to && !isValidDateParam(to as string)) {
    return 'Invalid "to" parameter: expected YYYY-MM-DD format';
  }
  if (limit !== undefined) {
    const parsed = parseInt(limit as string, 10);
    if (isNaN(parsed) || parsed < 1 || parsed > 10000) {
      return 'Invalid "limit" parameter: expected integer between 1 and 10000';
    }
  }
  return null;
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
      const validationError = validateQueryParams(req);
      if (validationError) {
        res.status(400).json({ error: validationError });
        return;
      }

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
      const validationError = validateQueryParams(req);
      if (validationError) {
        res.status(400).json({ error: validationError });
        return;
      }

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
        if (!sessionId || sessionId.trim().length === 0) {
          res.status(400).json({ error: 'sessionId parameter is required' });
          return;
        }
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
      const validationError = validateQueryParams(req);
      if (validationError) {
        res.status(400).json({ error: validationError });
        return;
      }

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
