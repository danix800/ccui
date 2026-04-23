import express from 'express';

import { messageIndexDb } from '@server/database/db';
import { extractProjectDirectory } from '@server/projects/discovery';
import appSessionService from '@server/services/app-session-service';
import indexer from '@server/services/indexer';
import { createLogger } from '@server/utils/logger';

import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);

const router = express.Router();

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unknown error';
}

interface SearchQueryParams {
  q: string;
  project?: string;
  session?: string;
  role?: string;
  limit?: string;
  offset?: string;
}

interface SuggestionsQueryParams {
  q?: string;
  project?: string;
}

// Search for messages across all sessions
router.get(
  '/search',
  async (
    req: Request<Record<string, never>, unknown, unknown, SearchQueryParams>,
    res: Response
  ): Promise<void> => {
    try {
      const { q, project, session, role, limit = '50', offset = '0' } = req.query;

      if (!q) {
        res.status(400).json({ error: 'Query parameter "q" is required' });
        return;
      }

      // Validate pagination params
      const parsedLimit = Math.min(parseInt(limit) || 50, 100); // Max 100 results
      const parsedOffset = parseInt(offset) || 0;

      const searchOptions = {
        projectPath: project || null,
        sessionId: session || null,
        role: role || null,
        limit: parsedLimit,
        offset: parsedOffset,
      };

      // Perform search
      const results = messageIndexDb.search(q, searchOptions);

      // Batch resolve provider session IDs → app_session_ids
      const providerSessionIds = [...new Set(results.results.map((r) => r.session_id))];
      const appSessionMap = messageIndexDb.resolveAppSessionIds(providerSessionIds);

      // For provider sessions that have no app_session mapping yet,
      // create one via ensureAppSessionForProviderSession so the frontend
      // always receives a valid app_session_id.
      const unresolvedIds = providerSessionIds.filter((id) => !appSessionMap[id]);
      if (unresolvedIds.length > 0) {
        // Collect unique (providerSessionId, projectName) pairs
        const sessionProjectMap = new Map<string, string>();
        for (const r of results.results) {
          if (!appSessionMap[r.session_id]) {
            sessionProjectMap.set(r.session_id, r.project_path);
          }
        }

        await Promise.all(
          [...sessionProjectMap.entries()].map(async ([provSessionId, projectName]) => {
            try {
              let projectPath: string;
              try {
                projectPath = await extractProjectDirectory(projectName);
              } catch {
                projectPath = '/' + projectName.replace(/-/g, '/');
              }
              const appSession = await appSessionService.ensureAppSessionForProviderSession({
                providerSessionId: provSessionId,
                projectPath,
                provider: 'claude',
              });
              if (appSession) {
                appSessionMap[provSessionId] = appSession.app_session_id;
              }
            } catch {
              // Leave unmapped — frontend will fall back to provider ID
            }
          })
        );
      }

      // Enrich results with app_session_id
      const enrichedResults = results.results.map((r) => ({
        ...r,
        app_session_id: appSessionMap[r.session_id] || null,
      }));

      // Format response
      res.json({
        query: q,
        ...results,
        results: enrichedResults,
        filters: {
          project: project || null,
          session: session || null,
          role: role || null,
        },
      });
    } catch (error: unknown) {
      log.error('Search failed', { err: getErrorMessage(error) });
      res.status(500).json({ error: 'Search failed', message: getErrorMessage(error) });
    }
  }
);

// Get indexing statistics
router.get('/search/stats', async (_req: Request, res: Response): Promise<void> => {
  try {
    const stats = indexer.getStats();
    res.json(stats);
  } catch (error: unknown) {
    log.error('Failed to get stats', { err: getErrorMessage(error) });
    res.status(500).json({ error: 'Failed to get statistics', message: getErrorMessage(error) });
  }
});

// Force reindex all messages
router.post('/search/reindex', async (req: Request, res: Response): Promise<void> => {
  try {
    // Start reindexing in background
    indexer.reindexAll().catch((error) => {
      log.error('Background reindex failed', { err: error });
    });

    res.json({
      message: 'Reindexing started in background',
      status: 'processing',
    });
  } catch (error: unknown) {
    log.error('Failed to start reindex', { err: getErrorMessage(error) });
    res.status(500).json({ error: 'Failed to start reindex', message: getErrorMessage(error) });
  }
});

// Get search suggestions (autocomplete)
router.get(
  '/search/suggestions',
  async (
    req: Request<Record<string, never>, unknown, unknown, SuggestionsQueryParams>,
    res: Response
  ): Promise<void> => {
    try {
      const { q, project: _project } = req.query;

      if (!q || q.length < 2) {
        res.json({ suggestions: [] });
        return;
      }

      // For now, return empty suggestions
      // This can be enhanced later with actual suggestions based on indexed content
      res.json({ suggestions: [] });
    } catch (error: unknown) {
      log.error('Failed to get suggestions', { err: getErrorMessage(error) });
      res.status(500).json({ error: 'Failed to get suggestions', message: getErrorMessage(error) });
    }
  }
);

export default router;
