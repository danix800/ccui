import express from 'express';

import { appSessionDb } from '@server/database/app-sessions';
import { knowledgeDb } from '@server/database/knowledge';
import { runKnowledgeCleanup } from '@server/jobs/knowledge-cleanup';
import knowledgeRepo from '@server/repositories/knowledge';
import { consolidateKnowledge } from '@server/services/knowledge-consolidation';
import knowledgeLifecycle from '@server/services/knowledge-lifecycle';
import { createLogger } from '@server/utils/logger';
import { resolveProjectId } from '@server/utils/project-identity';

import type { KnowledgeCategory, KnowledgeScope, KnowledgeDb } from '@server/database/knowledge';
import type { Request, Response, Router } from 'express';

interface KnowledgeDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

const VALID_CATEGORIES = ['pattern', 'decision', 'gotcha', 'preference', 'fact'] as const;

/**
 * Resolve an entry ID that may be a short prefix (< 36 chars) to a full UUID.
 * Returns { id } on success, or { error, status } on failure.
 */
function resolveEntryId(idOrPrefix: string): { id: string } | { error: string; status: number } {
  if (idOrPrefix.length >= 36) return { id: idOrPrefix };
  const matches = knowledgeDb.getByIds([idOrPrefix]);
  if (matches.length === 1) return { id: matches[0].id };
  if (matches.length === 0) return { error: 'Entry not found', status: 404 };
  return {
    error: `Ambiguous prefix '${idOrPrefix}', matches ${matches.length} entries`,
    status: 400,
  };
}

function isValidScope(scope: unknown): scope is KnowledgeScope {
  if (typeof scope !== 'string') return false;
  return (
    scope === 'global' ||
    scope.startsWith('project:') ||
    scope.startsWith('branch:') ||
    scope.startsWith('session:')
  );
}

function parseScope(scope: unknown): KnowledgeScope | undefined {
  if (scope === undefined || scope === null) return undefined;
  if (isValidScope(scope)) return scope;
  return undefined; // invalid — caller should reject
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
      title,
      scope,
      projectId: rawProjectId,
      projectPath,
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
    if (!VALID_CATEGORIES.includes(category as (typeof VALID_CATEGORIES)[number])) {
      res.status(400).json({ error: `category must be one of: ${VALID_CATEGORIES.join(', ')}` });
      return;
    }
    if (scope !== undefined && scope !== null && !isValidScope(scope)) {
      res.status(400).json({
        error:
          "scope must be 'global', 'project:<id>', 'branch:<name>', or 'session:<app-session-id>'",
      });
      return;
    }
    if (
      typeof scope === 'string' &&
      scope.startsWith('project:') &&
      !rawProjectId &&
      !projectPath
    ) {
      res
        .status(400)
        .json({ error: 'project_id or project_path is required when scope is project-scoped' });
      return;
    }

    // Resolve projectId: explicit value takes priority, then auto-resolve from projectPath
    let projectId = rawProjectId;
    if (!projectId && typeof projectPath === 'string') {
      try {
        projectId = resolveProjectId(projectPath);
        log.debug('Knowledge: resolved projectId from projectPath', { projectPath, projectId });
      } catch (err) {
        log.warn('Knowledge: failed to resolve projectId from projectPath', { projectPath, err });
      }
    }

    try {
      const { entry, similarEntries } = knowledgeRepo.save(content, category as KnowledgeCategory, {
        title: typeof title === 'string' ? title : undefined,
        scope: parseScope(scope),
        projectId: projectId as string | null | undefined,
        branch: branch as string | null | undefined,
        tags: Array.isArray(tags) ? (tags as string[]) : [],
        confidence: typeof confidence === 'number' ? confidence : undefined,
        sourceType: sourceType as 'session' | 'human' | 'extraction' | undefined,
        sourceId: sourceId as string | null | undefined,
        sourceTool: sourceTool as string | null | undefined,
        evidence: Array.isArray(evidence) ? (evidence as string[]) : [],
        supersedes: Array.isArray(supersedes) ? (supersedes as string[]) : [],
      });
      res.status(201).json({ success: true, entry, similarEntries });
    } catch (error) {
      log.error('Knowledge: save error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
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
      status,
      sourceType,
      tags,
      minConfidence,
      limit,
      offset,
      sortBy,
      includeDeprecated,
    } = req.query as Record<string, string | undefined>;

    try {
      // Lazy cleanup trigger — runs at most once per 24h
      knowledgeLifecycle.triggerIfStale();

      if (q) {
        // FTS search mode
        const entries = knowledgeRepo.query({
          query: q,
          scope: scope ?? null,
          projectId: projectId ?? null,
          category: (category as KnowledgeCategory | undefined) ?? null,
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
        const { entries, totalCount } = knowledgeRepo.list({
          scope: scope ?? null,
          category: (category as KnowledgeCategory | undefined) ?? null,
          status: (status as 'active' | 'deprecated' | 'contested' | undefined) ?? null,
          sourceType: sourceType ?? null,
          sortBy:
            (sortBy as
              | 'updated_at'
              | 'confidence'
              | 'use_count'
              | 'injection_count'
              | 'drop_count') ?? 'updated_at',
          limit: limit ? parseInt(limit) : 20,
          offset: offset ? parseInt(offset) : 0,
          includeDeprecated: includeDeprecated === 'true',
        });
        res.json({ success: true, entries, totalCount, mode: 'list' });
      }
    } catch (error) {
      log.error('Knowledge: query error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ============================================================================
  // POST /api/internal/knowledge/batch-get — get multiple entries by ID (prefix-aware)
  // ============================================================================
  router.post(
    '/knowledge/batch-get',
    localhostOnly,
    express.json(),
    (req: Request, res: Response): void => {
      const { ids, includeDeprecated, skipUsageTracking } = req.body as {
        ids?: string[];
        includeDeprecated?: boolean;
        skipUsageTracking?: boolean;
      };

      if (!ids || !Array.isArray(ids) || ids.length === 0) {
        res.status(400).json({ error: 'ids must be a non-empty array of strings' });
        return;
      }

      try {
        const entries = knowledgeDb.getByIds(ids, includeDeprecated === true);
        // Increment use_count for returned entries — this is the primary path
        // agents use to read full content (MCP get_knowledge → batch-get).
        // UI status-checks and hover previews pass skipUsageTracking to avoid inflating counts.
        if (!skipUsageTracking) {
          const foundIds = entries.map((e) => e.id);
          if (foundIds.length > 0) {
            knowledgeDb.incrementUseCountBatch(foundIds);
          }
        }
        res.json({ success: true, entries });
      } catch (error) {
        log.error('Knowledge: batch-get error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ============================================================================
  // GET /api/internal/knowledge/stats — aggregate stats
  // ============================================================================
  router.get('/knowledge/stats', localhostOnly, (_req: Request, res: Response): void => {
    try {
      const stats = knowledgeRepo.stats();
      res.json({ success: true, ...stats });
    } catch (error) {
      log.error('Knowledge: stats error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ============================================================================
  // GET /api/internal/knowledge/metrics — detailed observability metrics
  // ============================================================================
  router.get('/knowledge/metrics', localhostOnly, (req: Request, res: Response): void => {
    try {
      const days = parseInt(req.query.days as string) || 7;
      const metrics = knowledgeRepo.metrics(days);
      res.json({ success: true, days, ...metrics });
    } catch (error) {
      log.error('Knowledge: metrics error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ============================================================================
  // GET /api/internal/knowledge/metrics/history — metrics trend over time
  // ============================================================================
  router.get('/knowledge/metrics/history', localhostOnly, (req: Request, res: Response): void => {
    const days = parseInt(req.query.days as string, 10) || 30;
    const clampedDays = Math.min(Math.max(days, 1), 90); // 1-90 day range

    try {
      const history = (knowledgeDb as unknown as KnowledgeDb).getMetricsHistory(clampedDays);
      res.json({ success: true, days: clampedDays, ...history });
    } catch (error) {
      log.error('Knowledge: metrics history error', { err: error, days: clampedDays });
      res.status(500).json({ error: 'Failed to retrieve metrics history' });
    }
  });

  // ============================================================================
  // GET /api/internal/knowledge/lifecycle/status — lifecycle service status
  // ============================================================================
  router.get('/knowledge/lifecycle/status', localhostOnly, (_req: Request, res: Response): void => {
    try {
      const status = knowledgeLifecycle.getStatus();
      res.json({ success: true, ...status });
    } catch (error) {
      log.error('Knowledge: lifecycle status error', { err: error });
      res.status(500).json({ error: 'Failed to retrieve lifecycle status' });
    }
  });

  // ============================================================================
  // POST /api/internal/knowledge/cleanup — run lifecycle cleanup
  // ============================================================================
  router.post('/knowledge/cleanup', localhostOnly, (_req: Request, res: Response): void => {
    try {
      const stats = runKnowledgeCleanup();
      res.json({ success: true, ...stats });
    } catch (error) {
      log.error('Knowledge: cleanup error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ============================================================================
  // POST /api/internal/knowledge/:id/reinforce — reinforce confidence
  // ============================================================================
  router.post(
    '/knowledge/:id/reinforce',
    localhostOnly,
    express.json(),
    (req: Request, res: Response): void => {
      try {
        const resolved = resolveEntryId(req.params.id);
        if ('error' in resolved) {
          res.status(resolved.status).json({ error: resolved.error });
          return;
        }
        const { confidence } = (req.body as Record<string, unknown>) ?? {};
        const result = knowledgeRepo.reinforce(
          resolved.id,
          typeof confidence === 'number' ? confidence : undefined
        );
        if (!result.success) {
          res.status(404).json({ error: 'Entry not found' });
          return;
        }
        res.json({ success: true, confidence: result.confidence });
      } catch (error) {
        log.error('Knowledge: reinforce error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ============================================================================
  // GET /api/internal/knowledge/session-refs/:sessionId — get session knowledge refs
  // ============================================================================
  router.get(
    '/knowledge/session-refs/:sessionId',
    localhostOnly,
    (req: Request, res: Response): void => {
      try {
        const refs = knowledgeRepo.getSessionRefsWithEntries(req.params.sessionId);
        res.json({ success: true, refs });
      } catch (error) {
        log.error('Knowledge: session refs error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ============================================================================
  // POST /api/internal/knowledge/session-refs — batch add session refs
  // ============================================================================
  router.post(
    '/knowledge/session-refs',
    localhostOnly,
    express.json(),
    (req: Request, res: Response): void => {
      try {
        const { sessionId, entryIds, refType } = req.body as {
          sessionId?: string;
          entryIds?: string[];
          refType?: string;
        };

        if (!sessionId || !entryIds || !refType) {
          res.status(400).json({ error: 'sessionId, entryIds, and refType are required' });
          return;
        }

        knowledgeRepo.addSessionRefs(sessionId, entryIds, refType);
        res.json({ success: true, count: entryIds.length });
      } catch (error) {
        log.error('Knowledge: add session refs error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ============================================================================
  // GET /api/internal/knowledge/observability — injection/feedback/threshold stats
  // ============================================================================
  router.get('/knowledge/observability', localhostOnly, (req: Request, res: Response): void => {
    try {
      const days = parseInt(req.query.days as string, 10) || 7;
      const stats = knowledgeRepo.getObservabilityStats(days);
      res.json(stats);
    } catch (error) {
      log.error('Knowledge: observability error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ============================================================================
  // GET /api/internal/knowledge/:id — get single entry
  // ============================================================================
  router.get('/knowledge/:id', localhostOnly, (req: Request, res: Response): void => {
    const { id } = req.params;

    try {
      const entry = knowledgeRepo.findById(id);
      if (!entry) {
        res.status(404).json({ error: 'Knowledge entry not found' });
        return;
      }
      res.json({ success: true, entry });
    } catch (error) {
      log.error('Knowledge: get error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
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
        title,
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

      if (scope !== undefined && scope !== null && !isValidScope(scope)) {
        res.status(400).json({
          error:
            "scope must be 'global', 'project:<id>', 'branch:<name>', or 'session:<app-session-id>'",
        });
        return;
      }

      try {
        const entry = knowledgeRepo.update(id, {
          content: typeof content === 'string' ? content : undefined,
          title: typeof title === 'string' ? title : undefined,
          category: category as KnowledgeCategory | undefined,
          scope: parseScope(scope),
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
    }
  );

  // ============================================================================
  // POST /api/internal/knowledge/reseed — reseed (force=true skips checksum)
  // ============================================================================
  router.post(
    '/knowledge/reseed',
    localhostOnly,
    express.json(),
    (req: Request, res: Response): void => {
      try {
        const force = (req.body as { force?: boolean })?.force === true;
        if (force) {
          const result = knowledgeRepo.reseed();
          log.info('Knowledge: forced reseed completed', result);
          res.json({ success: true, forced: true, ...result });
          return;
        }
        const result = knowledgeRepo.reseedIfChanged();
        if (result === null) {
          res.json({ success: true, skipped: true, reason: 'seed file unchanged' });
          return;
        }
        log.info('Knowledge: reseed completed', result);
        res.json({ success: true, ...result });
      } catch (error) {
        log.error('Knowledge: reseed error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ============================================================================
  // DELETE /api/internal/knowledge/all — factory reset
  // ============================================================================
  router.delete('/knowledge/all', localhostOnly, (_req: Request, res: Response): void => {
    try {
      const result = knowledgeRepo.clearAll();
      log.info('Knowledge: factory reset completed', result);
      res.json({ success: true, ...result });
    } catch (error) {
      log.error('Knowledge: factory reset error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ============================================================================
  // DELETE /api/internal/knowledge/:id — delete entry
  // ============================================================================
  router.delete('/knowledge/:id', localhostOnly, (req: Request, res: Response): void => {
    try {
      const resolved = resolveEntryId(req.params.id);
      if ('error' in resolved) {
        res.status(resolved.status).json({ error: resolved.error });
        return;
      }
      const deleted = knowledgeRepo.delete(resolved.id);
      if (!deleted) {
        res.status(404).json({ error: 'Knowledge entry not found' });
        return;
      }
      res.json({ success: true, message: 'Deleted' });
    } catch (error) {
      log.error('Knowledge: delete error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ============================================================================
  // POST /api/internal/knowledge/:id/link — link/supersede/deprecate/contest
  // ============================================================================
  router.post(
    '/knowledge/:id/link',
    localhostOnly,
    express.json(),
    (req: Request, res: Response): void => {
      const resolved = resolveEntryId(req.params.id);
      if ('error' in resolved) {
        res.status(resolved.status).json({ error: resolved.error });
        return;
      }
      const { action, targetId, reason } = req.body as Record<string, unknown>;

      const validActions = ['supersede', 'deprecate', 'contest'];
      if (!action || !validActions.includes(action as string)) {
        res.status(400).json({ error: `action must be one of: ${validActions.join(', ')}` });
        return;
      }

      // Also resolve targetId if it's a short prefix
      let resolvedTargetId = (targetId as string) ?? null;
      if (resolvedTargetId && resolvedTargetId.length < 36) {
        const targetResolved = resolveEntryId(resolvedTargetId);
        if ('error' in targetResolved) {
          res.status(targetResolved.status).json({ error: `target: ${targetResolved.error}` });
          return;
        }
        resolvedTargetId = targetResolved.id;
      }

      try {
        const result = knowledgeRepo.link(
          resolved.id,
          action as 'supersede' | 'deprecate' | 'contest',
          resolvedTargetId,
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
    }
  );

  // ============================================================================
  // POST /api/internal/knowledge/:id/feedback — submit human feedback
  // ============================================================================
  router.post(
    '/knowledge/:id/feedback',
    localhostOnly,
    express.json(),
    (req: Request, res: Response): void => {
      try {
        const { sessionId, rating, refType, ratingType, source } = req.body as {
          sessionId?: string;
          rating?: string;
          refType?: string;
          ratingType?: string;
          source?: string;
        };

        if (!sessionId || !rating || !refType) {
          res.status(400).json({ error: 'sessionId, rating, and refType are required' });
          return;
        }

        if (!['good', 'poor'].includes(rating)) {
          res.status(400).json({ error: 'rating must be good or poor' });
          return;
        }

        const validRatingTypes = ['relevance', 'quality'];
        const validSources = ['human', 'agent'];

        const result = knowledgeRepo.submitFeedback(
          req.params.id,
          sessionId,
          rating as 'good' | 'poor',
          refType,
          validRatingTypes.includes(ratingType ?? '')
            ? (ratingType as 'relevance' | 'quality')
            : 'relevance',
          validSources.includes(source ?? '') ? (source as 'human' | 'agent') : 'human'
        );

        // Increment per-entry feedback counter
        knowledgeDb.incrementFeedback(req.params.id, rating === 'good');

        if (!result.success) {
          res.status(404).json({ error: 'Entry not found' });
          return;
        }

        res.json({
          success: true,
          confidence: result.confidence,
          rating,
          ratingType: ratingType ?? 'relevance',
        });
      } catch (error) {
        log.error('Knowledge: feedback error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ============================================================================
  // GET /api/internal/knowledge/:id/feedback — get feedback history
  // ============================================================================
  router.get('/knowledge/:id/feedback', localhostOnly, (req: Request, res: Response): void => {
    try {
      const result = knowledgeRepo.getEntryFeedback(req.params.id);
      res.json({ success: true, ...result });
    } catch (error) {
      log.error('Knowledge: get feedback error', { err: error });
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ============================================================================
  // POST /api/internal/knowledge/session-links — create session links
  // ============================================================================
  router.post(
    '/knowledge/session-links',
    localhostOnly,
    express.json(),
    (req: Request, res: Response): void => {
      try {
        const { sourceSessionId, targetSessionId, bidirectional } = req.body;
        if (!sourceSessionId || !targetSessionId) {
          res.status(400).json({ error: 'sourceSessionId and targetSessionId are required' });
          return;
        }
        knowledgeRepo.insertSessionLink(sourceSessionId, targetSessionId, 'manual');
        if (bidirectional !== false) {
          knowledgeRepo.insertSessionLink(targetSessionId, sourceSessionId, 'manual');
        }
        log.info('Session link created via API', {
          source: sourceSessionId.slice(0, 16),
          target: targetSessionId.slice(0, 16),
          bidirectional: bidirectional !== false,
        });
        res.json({
          success: true,
          sourceSessionId,
          targetSessionId,
          bidirectional: bidirectional !== false,
        });
      } catch (error) {
        log.error('Knowledge: create session link error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ============================================================================
  // GET /api/internal/knowledge/session-links/search — search sessions (cross-project)
  // ============================================================================
  router.get(
    '/knowledge/session-links/search',
    localhostOnly,
    (req: Request, res: Response): void => {
      try {
        const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
        const excludeRaw = typeof req.query.excludeIds === 'string' ? req.query.excludeIds : '';
        const excludeIds = excludeRaw ? excludeRaw.split(',').filter(Boolean) : [];
        const projectPath =
          typeof req.query.projectPath === 'string' ? req.query.projectPath : undefined;

        const rows = appSessionDb.searchSessions(q, {
          excludeIds,
          limit: 20,
          preferProjectPath: projectPath,
        });
        const sessions = rows.map((r) => ({
          id: r.app_session_id,
          summary: r.summary || r.title || r.app_session_id.slice(0, 16),
          projectPath: r.project_path,
          projectName: r.project_path.split('/').pop() || r.project_path,
          lastActivity: r.last_activity,
          provider: r.provider,
          // Extended fields populated by searchSessions for the picker UI.
          lastUserMessage: r.last_user_message ?? null,
          branch: r.branch ?? null,
        }));

        res.json({ success: true, sessions });
      } catch (error) {
        log.error('Knowledge: search sessions error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ============================================================================
  // GET /api/internal/knowledge/session-links/:sessionId — get session links
  // ============================================================================
  router.get(
    '/knowledge/session-links/:sessionId',
    localhostOnly,
    (req: Request, res: Response): void => {
      try {
        const links = knowledgeRepo.getSessionLinks(req.params.sessionId);
        res.json({ success: true, links });
      } catch (error) {
        log.error('Knowledge: get session links error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ============================================================================
  // DELETE /api/internal/knowledge/session-links/:sessionId/:targetSessionId
  // ============================================================================
  router.delete(
    '/knowledge/session-links/:sessionId/:targetSessionId',
    localhostOnly,
    (req: Request, res: Response): void => {
      try {
        const { sessionId, targetSessionId } = req.params;
        const deleted = knowledgeRepo.deleteLinkBetween(sessionId, targetSessionId);
        log.info('Session link deleted via API', {
          session: sessionId.slice(0, 16),
          target: targetSessionId.slice(0, 16),
          deleted,
        });
        res.json({ success: true, deleted });
      } catch (error) {
        log.error('Knowledge: delete session link error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  // ============================================================================
  // POST /api/internal/knowledge/consolidate — second-order extraction
  // ============================================================================
  router.post(
    '/knowledge/consolidate',
    localhostOnly,
    express.json(),
    async (req: Request, res: Response): Promise<void> => {
      try {
        const { scope, category, minEntries, dryRun } = req.body as {
          scope?: string;
          category?: string;
          minEntries?: number;
          dryRun?: boolean;
        };

        const result = await consolidateKnowledge({
          scope,
          category,
          minEntries,
          dryRun,
        });

        res.json({ success: true, ...result });
      } catch (error) {
        log.error('Knowledge consolidation error', { err: error });
        res.status(500).json({ error: (error as Error).message });
      }
    }
  );

  return router;
}
