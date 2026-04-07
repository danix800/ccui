import express from 'express';

import knowledgeRepo from '@server/repositories/knowledge';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router } from 'express';

interface KnowledgeDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

export default function createKnowledgeRouter(dependencies: KnowledgeDependencies): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();
  const log = createLogger(import.meta.url);

  // ============================================================================
  // POST /api/internal/knowledge — save entry
  // ============================================================================
  router.post('/knowledge', localhostOnly, express.json(), (req: Request, res: Response): void => {
    const {
      content,
      category,
      scope,
      projectId,
      branch,
      tags,
      confidence,
      sourceType,
      sourceId,
      sourceTool,
      evidence,
      supersedes,
    } = req.body as Record<string, unknown>;

    if (!content || typeof content !== 'string') {
      res.status(400).json({ error: 'content is required' });
      return;
    }
    if (!category || typeof category !== 'string') {
      res.status(400).json({ error: 'category is required' });
      return;
    }

    const validCategories = ['pattern', 'decision', 'gotcha', 'preference', 'fact'];
    if (!validCategories.includes(category)) {
      res.status(400).json({ error: `category must be one of: ${validCategories.join(', ')}` });
      return;
    }

    void (async () => {
      try {
        const { entry, created } = await knowledgeRepo.save(
          content,
          category as 'pattern' | 'decision' | 'gotcha' | 'preference' | 'fact',
          {
            scope: scope as string | undefined as never,
            projectId: projectId as string | null | undefined,
            branch: branch as string | null | undefined,
            tags: Array.isArray(tags) ? (tags as string[]) : [],
            confidence: typeof confidence === 'number' ? confidence : undefined,
            sourceType: sourceType as 'session' | 'human' | 'extraction' | undefined,
            sourceId: sourceId as string | null | undefined,
            sourceTool: sourceTool as string | null | undefined,
            evidence: Array.isArray(evidence) ? (evidence as string[]) : [],
            supersedes: Array.isArray(supersedes) ? (supersedes as string[]) : [],
          }
        );
        res.status(created ? 201 : 200).json({ success: true, entry, created });
      } catch (error) {
        log.error('Knowledge: save error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    })();
  });

  // ============================================================================
  // GET /api/internal/knowledge — query/list
  // ============================================================================
  router.get('/knowledge', localhostOnly, (req: Request, res: Response): void => {
    const {
      q,
      scope,
      projectId,
      category,
      tags,
      minConfidence,
      limit,
      offset,
      sortBy,
      includeDeprecated,
    } = req.query as Record<string, string | undefined>;

    void (async () => {
      try {
        if (q) {
          // FTS search mode
          const entries = await knowledgeRepo.query({
            query: q,
            scope: scope ?? null,
            projectId: projectId ?? null,
            category:
              (category as 'pattern' | 'decision' | 'gotcha' | 'preference' | 'fact' | undefined) ??
              null,
            tags: tags
              ? tags
                  .split(',')
                  .map((t) => t.trim())
                  .filter(Boolean)
              : [],
            minConfidence: minConfidence ? parseFloat(minConfidence) : 0.3,
            limit: limit ? parseInt(limit) : 20,
            includeDeprecated: includeDeprecated === 'true',
          });
          res.json({ success: true, entries, mode: 'search' });
        } else {
          // List mode
          const entries = await knowledgeRepo.list({
            scope: scope ?? null,
            category:
              (category as 'pattern' | 'decision' | 'gotcha' | 'preference' | 'fact' | undefined) ??
              null,
            sortBy: (sortBy as 'updated_at' | 'confidence' | 'use_count') ?? 'updated_at',
            limit: limit ? parseInt(limit) : 20,
            offset: offset ? parseInt(offset) : 0,
          });
          res.json({ success: true, entries, mode: 'list' });
        }
      } catch (error) {
        log.error('Knowledge: query error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    })();
  });

  // ============================================================================
  // GET /api/internal/knowledge/:id — get single entry
  // ============================================================================
  router.get('/knowledge/:id', localhostOnly, (req: Request, res: Response): void => {
    const { id } = req.params;

    void (async () => {
      try {
        const entry = await knowledgeRepo.findById(id);
        if (!entry) {
          res.status(404).json({ error: 'Knowledge entry not found' });
          return;
        }
        res.json({ success: true, entry });
      } catch (error) {
        log.error('Knowledge: get error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    })();
  });

  // ============================================================================
  // PUT /api/internal/knowledge/:id — update entry
  // ============================================================================
  router.put(
    '/knowledge/:id',
    localhostOnly,
    express.json(),
    (req: Request, res: Response): void => {
      const { id } = req.params;
      const {
        content,
        category,
        scope,
        projectId,
        branch,
        tags,
        confidence,
        evidence,
        status,
        supersedes,
      } = req.body as Record<string, unknown>;

      void (async () => {
        try {
          const entry = await knowledgeRepo.update(id, {
            content: typeof content === 'string' ? content : undefined,
            category: category as
              | 'pattern'
              | 'decision'
              | 'gotcha'
              | 'preference'
              | 'fact'
              | undefined,
            scope: scope as string | undefined as never,
            projectId: projectId as string | null | undefined,
            branch: branch as string | null | undefined,
            tags: Array.isArray(tags) ? (tags as string[]) : undefined,
            confidence: typeof confidence === 'number' ? confidence : undefined,
            evidence: Array.isArray(evidence) ? (evidence as string[]) : undefined,
            status: status as 'active' | 'deprecated' | 'contested' | undefined,
            supersedes: Array.isArray(supersedes) ? (supersedes as string[]) : undefined,
          });
          if (!entry) {
            res.status(404).json({ error: 'Knowledge entry not found' });
            return;
          }
          res.json({ success: true, entry });
        } catch (error) {
          log.error('Knowledge: update error', { err: error });
          res.status(500).json({ error: (error as Error).message });
        }
      })();
    }
  );

  // ============================================================================
  // DELETE /api/internal/knowledge/:id — delete entry
  // ============================================================================
  router.delete('/knowledge/:id', localhostOnly, (req: Request, res: Response): void => {
    const { id } = req.params;

    void (async () => {
      try {
        const deleted = await knowledgeRepo.delete(id);
        if (!deleted) {
          res.status(404).json({ error: 'Knowledge entry not found' });
          return;
        }
        res.json({ success: true, message: 'Deleted' });
      } catch (error) {
        log.error('Knowledge: delete error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    })();
  });

  // ============================================================================
  // POST /api/internal/knowledge/:id/link — link/supersede/deprecate/contest
  // ============================================================================
  router.post(
    '/knowledge/:id/link',
    localhostOnly,
    express.json(),
    (req: Request, res: Response): void => {
      const { id } = req.params;
      const { action, targetId, reason } = req.body as Record<string, unknown>;

      const validActions = ['supersede', 'deprecate', 'contest'];
      if (!action || !validActions.includes(action as string)) {
        res.status(400).json({ error: `action must be one of: ${validActions.join(', ')}` });
        return;
      }

      void (async () => {
        try {
          const result = await knowledgeRepo.link(
            id,
            action as 'supersede' | 'deprecate' | 'contest',
            (targetId as string) ?? null,
            reason as string | undefined
          );
          if (!result.success) {
            res.status(404).json({ error: 'Knowledge entry not found' });
            return;
          }
          res.json({ success: true, entry: result.entry, target: result.target });
        } catch (error) {
          log.error('Knowledge: link error', { err: error });
          res.status(500).json({ error: (error as Error).message });
        }
      })();
    }
  );

  return router;
}
