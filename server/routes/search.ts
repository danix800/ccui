import express from 'express';

import { messageIndexDb } from '../database/db.js';
import indexer from '../services/indexer.js';

import type { Request, Response } from 'express';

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

type StatsQueryParams = Record<string, unknown>;

interface SuggestionsQueryParams {
  q?: string;
  project?: string;
}

// Search for messages across all sessions
router.get(
  '/search',
  async (
    req: Request<
      Record<string, unknown>,
      Record<string, unknown>,
      Record<string, unknown>,
      SearchQueryParams
    >,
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

      // Format response
      res.json({
        query: q,
        ...results,
        filters: {
          project: project || null,
          session: session || null,
          role: role || null,
        },
      });
    } catch (error: unknown) {
      console.error('[ERROR] Search failed:', getErrorMessage(error));
      res.status(500).json({ error: 'Search failed', message: getErrorMessage(error) });
    }
  }
);

// Get indexing statistics
router.get(
  '/search/stats',
  async (
    req: Request<
      Record<string, unknown>,
      Record<string, unknown>,
      Record<string, unknown>,
      StatsQueryParams
    >,
    res: Response
  ): Promise<void> => {
    try {
      const stats = indexer.getStats();
      res.json(stats);
    } catch (error: unknown) {
      console.error('[ERROR] Failed to get stats:', getErrorMessage(error));
      res.status(500).json({ error: 'Failed to get statistics', message: getErrorMessage(error) });
    }
  }
);

// Force reindex all messages
router.post('/search/reindex', async (req: Request, res: Response): Promise<void> => {
  try {
    // Start reindexing in background
    indexer.reindexAll().catch((error) => {
      console.error('[ERROR] Background reindex failed:', error);
    });

    res.json({
      message: 'Reindexing started in background',
      status: 'processing',
    });
  } catch (error: unknown) {
    console.error('[ERROR] Failed to start reindex:', getErrorMessage(error));
    res.status(500).json({ error: 'Failed to start reindex', message: getErrorMessage(error) });
  }
});

// Get search suggestions (autocomplete)
router.get(
  '/search/suggestions',
  async (
    req: Request<
      Record<string, unknown>,
      Record<string, unknown>,
      Record<string, unknown>,
      SuggestionsQueryParams
    >,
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
      console.error('[ERROR] Failed to get suggestions:', getErrorMessage(error));
      res.status(500).json({ error: 'Failed to get suggestions', message: getErrorMessage(error) });
    }
  }
);

export default router;
