import express from 'express';

import { notebookDb, userDb } from '@server/database/db';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, Router } from 'express';

interface NotebooksDependencies {
  localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

export default function createNotebooksRouter(dependencies: NotebooksDependencies): Router {
  const { localhostOnly } = dependencies;
  const router = express.Router();

  const log = createLogger(import.meta.url);

  /** Resolve the default (first) user for internal API calls. */
  function getDefaultUserId(): number | null {
    const user = userDb.getFirstUser();
    return user?.id ?? null;
  }

  // GET /api/internal/notebooks — list all notebooks
  router.get('/notebooks', localhostOnly, (req: Request, res: Response): void => {
    const userId = getDefaultUserId();
    if (!userId) {
      res.status(500).json({ error: 'No user found in database' });
      return;
    }
    try {
      const notebooks = notebookDb.getAll(userId);
      res.json({ success: true, notebooks });
    } catch (error) {
      log.error('Error fetching notebooks:', { err: error });
      res.status(500).json({ error: 'Failed to fetch notebooks' });
    }
  });

  // GET /api/internal/notebooks/:id — get single notebook with content
  router.get('/notebooks/:id', localhostOnly, (req: Request, res: Response): void => {
    const userId = getDefaultUserId();
    if (!userId) {
      res.status(500).json({ error: 'No user found in database' });
      return;
    }
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: 'Invalid notebook ID' });
      return;
    }
    try {
      const notebook = notebookDb.getById(id, userId);
      if (!notebook) {
        res.status(404).json({ error: 'Notebook not found' });
        return;
      }
      res.json({ success: true, notebook });
    } catch (error) {
      log.error('Error fetching notebook:', { err: error });
      res.status(500).json({ error: 'Failed to fetch notebook' });
    }
  });

  // POST /api/internal/notebooks — create a new notebook
  router.post('/notebooks', localhostOnly, (req: Request, res: Response): void => {
    const userId = getDefaultUserId();
    if (!userId) {
      res.status(500).json({ error: 'No user found in database' });
      return;
    }
    try {
      const { title, content } = req.body as { title?: string; content?: string };
      const notebook = notebookDb.create(userId, title || 'Untitled', content || '');
      res.status(201).json({ success: true, notebook });
    } catch (error) {
      log.error('Error creating notebook:', { err: error });
      res.status(500).json({ error: 'Failed to create notebook' });
    }
  });

  // PUT /api/internal/notebooks/:id — update a notebook
  router.put('/notebooks/:id', localhostOnly, (req: Request, res: Response): void => {
    const userId = getDefaultUserId();
    if (!userId) {
      res.status(500).json({ error: 'No user found in database' });
      return;
    }
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: 'Invalid notebook ID' });
      return;
    }
    try {
      const { title, content } = req.body as { title?: string; content?: string };
      const notebook = notebookDb.update(id, userId, { title, content });
      if (!notebook) {
        res.status(404).json({ error: 'Notebook not found' });
        return;
      }
      res.json({ success: true, notebook });
    } catch (error) {
      log.error('Error updating notebook:', { err: error });
      res.status(500).json({ error: 'Failed to update notebook' });
    }
  });

  // DELETE /api/internal/notebooks/:id — delete a notebook
  router.delete('/notebooks/:id', localhostOnly, (req: Request, res: Response): void => {
    const userId = getDefaultUserId();
    if (!userId) {
      res.status(500).json({ error: 'No user found in database' });
      return;
    }
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: 'Invalid notebook ID' });
      return;
    }
    try {
      const deleted = notebookDb.delete(id, userId);
      if (!deleted) {
        res.status(404).json({ error: 'Notebook not found' });
        return;
      }
      res.json({ success: true });
    } catch (error) {
      log.error('Error deleting notebook:', { err: error });
      res.status(500).json({ error: 'Failed to delete notebook' });
    }
  });

  return router;
}
