import express from 'express';

import { harnessDb } from '@server/harness/database/harness-db';
import { queryObservability } from '@server/harness/observability/query-router';
import { createLogger } from '@server/utils/logger';

import type { FeatureStatus, ArtifactType } from '@shared/types/harness';
import type { Request, Response, Router, NextFunction } from 'express';

const log = createLogger(import.meta.url);

interface HarnessDependencies {
  localhostOnly: (req: Request, res: Response, next: NextFunction) => void;
}

export default function createHarnessRouter(dependencies: HarnessDependencies): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();

  // ── Feature Lists ──

  // POST /harness/feature-lists
  router.post(
    '/harness/feature-lists',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { id, sessionId, projectPath, features } = req.body;
        if (!id || !sessionId || !features || !Array.isArray(features)) {
          return res.status(400).json({ error: 'id, sessionId, and features[] are required' });
        }
        const list = harnessDb.createFeatureList({ id, sessionId, projectPath, features });
        res.status(201).json({ success: true, data: list });
      } catch (error) {
        log.error('create feature list error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // GET /harness/feature-lists/:id
  router.get('/harness/feature-lists/:id', localhostOnly, (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const status = req.query.status as string | undefined;
      const list = harnessDb.getFeatureList(id, status as FeatureStatus | undefined);
      if (!list) return res.status(404).json({ error: 'Feature list not found' });
      res.json({ success: true, data: list });
    } catch (error) {
      log.error('get feature list error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // GET /harness/feature-lists/by-session/:sessionId
  router.get(
    '/harness/feature-lists/by-session/:sessionId',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const list = harnessDb.getFeatureListBySession(req.params.sessionId);
        if (!list) return res.status(404).json({ error: 'Feature list not found for session' });
        res.json({ success: true, data: list });
      } catch (error) {
        log.error('get feature list by session error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // PUT /harness/feature-items/:featureId
  router.put(
    '/harness/feature-items/:featureId',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { featureId } = req.params;
        const { status, notes } = req.body;
        if (!status) return res.status(400).json({ error: 'status is required' });
        const updated = harnessDb.updateFeature(featureId, { status, notes });
        if (!updated) return res.status(404).json({ error: 'Feature item not found' });
        res.json({ success: true });
      } catch (error) {
        log.error('update feature error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // GET /harness/feature-lists/:id/stats
  router.get('/harness/feature-lists/:id/stats', localhostOnly, (req: Request, res: Response) => {
    try {
      const stats = harnessDb.getFeatureStats(req.params.id);
      res.json({ success: true, data: stats });
    } catch (error) {
      log.error('get feature stats error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Harness Artifacts ──

  // POST /harness/artifacts
  router.post(
    '/harness/artifacts',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      try {
        const { id, sessionId, type, payload, relatedSessionId, featureListId, recommendation } =
          req.body;
        if (!id || !sessionId || !type || !payload) {
          return res.status(400).json({ error: 'id, sessionId, type, and payload are required' });
        }
        const artifact = harnessDb.createArtifact(id, sessionId, type, payload, {
          relatedSessionId,
          featureListId,
          recommendation,
        });
        res.status(201).json({ success: true, data: artifact });
      } catch (error) {
        log.error('create artifact error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // GET /harness/artifacts/:id
  router.get('/harness/artifacts/:id', localhostOnly, (req: Request, res: Response) => {
    try {
      const artifact = harnessDb.getArtifact(req.params.id);
      if (!artifact) return res.status(404).json({ error: 'Artifact not found' });
      res.json({ success: true, data: artifact });
    } catch (error) {
      log.error('get artifact error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // GET /harness/artifacts/by-session/:sessionId
  router.get(
    '/harness/artifacts/by-session/:sessionId',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const type = req.query.type as string | undefined;
        const artifacts = harnessDb.getArtifactsBySession(
          req.params.sessionId,
          type as ArtifactType | undefined
        );
        res.json({ success: true, data: artifacts });
      } catch (error) {
        log.error('get artifacts by session error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // GET /harness/artifacts/by-related/:relatedSessionId
  router.get(
    '/harness/artifacts/by-related/:relatedSessionId',
    localhostOnly,
    (req: Request, res: Response) => {
      try {
        const type = req.query.type as string | undefined;
        const artifact = harnessDb.getArtifactByRelatedSession(
          req.params.relatedSessionId,
          type as ArtifactType | undefined
        );
        if (!artifact) return res.status(404).json({ error: 'Artifact not found' });
        res.json({ success: true, data: artifact });
      } catch (error) {
        log.error('get artifact by related session error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ── Observability ──

  // POST /harness/observability/query
  router.post(
    '/harness/observability/query',
    localhostOnly,
    express.json(),
    async (req: Request, res: Response) => {
      try {
        const { source, queryType, query, timeRange } = req.body;
        if (!queryType || !query) {
          return res.status(400).json({ error: 'queryType and query are required' });
        }
        const result = await queryObservability({ source, queryType, query, timeRange });
        res.json({ success: true, data: result });
      } catch (error) {
        log.error('observability query error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  return router;
}
