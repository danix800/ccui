import express from 'express';

import { archiveDb } from '@server/database/archive';

import type { Request, Response, Router } from 'express';

interface ArchiveDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

export default function createArchiveRouter(dependencies: ArchiveDependencies): Router {
  const { localhostOnly } = dependencies;

  const router = express.Router();

  // List archived sessions
  router.get('/archives/sessions', localhostOnly, (req: Request, res: Response) => {
    try {
      const projectPath = req.query.project_path as string | undefined;
      const limit = parseInt(req.query.limit as string) || 20;
      const offset = parseInt(req.query.offset as string) || 0;

      const { sessions, total } = archiveDb.listArchivedSessions({
        projectPath,
        limit,
        offset,
      });

      res.json({ sessions, total, limit, offset, hasMore: offset + limit < total });
    } catch (err: unknown) {
      const error = err as Error;
      res.status(500).json({ error: error.message });
    }
  });

  // Get archived session detail with messages
  router.get('/archives/sessions/:sessionId', localhostOnly, (req: Request, res: Response) => {
    try {
      const { sessionId } = req.params;
      const limit = parseInt(req.query.limit as string) || 50;
      const offset = parseInt(req.query.offset as string) || 0;

      const session = archiveDb.getArchivedSession(sessionId);
      if (!session) {
        return res.status(404).json({ error: 'Archived session not found' });
      }

      const { messages, total, hasMore } = archiveDb.getArchivedMessages(sessionId, {
        limit,
        offset,
      });

      res.json({ session, messages, total, limit, offset, hasMore });
    } catch (err: unknown) {
      const error = err as Error;
      res.status(500).json({ error: error.message });
    }
  });

  // Search archived messages
  router.get('/archives/search', localhostOnly, (req: Request, res: Response) => {
    try {
      const query = req.query.q as string;
      if (!query) {
        return res.status(400).json({ error: 'Query parameter "q" is required' });
      }

      const projectPath = req.query.project_path as string | undefined;
      const limit = parseInt(req.query.limit as string) || 100;

      const results = archiveDb.searchArchives(query, { projectPath, limit });
      res.json({ results, total: results.length });
    } catch (err: unknown) {
      const error = err as Error;
      res.status(500).json({ error: error.message });
    }
  });

  // Permanently delete archived session
  router.delete('/archives/sessions/:sessionId', localhostOnly, (req: Request, res: Response) => {
    try {
      const { sessionId } = req.params;
      const deleted = archiveDb.deleteArchivedSession(sessionId);
      if (!deleted) {
        return res.status(404).json({ error: 'Archived session not found' });
      }
      res.json({ success: true });
    } catch (err: unknown) {
      const error = err as Error;
      res.status(500).json({ error: error.message });
    }
  });

  return router;
}
