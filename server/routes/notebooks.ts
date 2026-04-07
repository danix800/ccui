import express from 'express';

import { notebookDb } from '@server/database/db';
import { authenticateToken } from '@server/middleware/auth';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, RequestHandler } from 'express';

const log = createLogger(import.meta.url);

type UserInfo = {
  id: number;
  username: string;
};

const router = express.Router();

// Get all notebooks for current user (list only, no content)
router.get(
  '/',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const user = (req as Request & { user: UserInfo }).user;
      const notebooks = notebookDb.getAll(user.id);
      res.json({ success: true, notebooks });
    } catch (error) {
      log.error('Error fetching notebooks', { err: error });
      res.status(500).json({ error: 'Failed to fetch notebooks' });
    }
  }
);

// Get single notebook with content
router.get(
  '/:id',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const user = (req as Request & { user: UserInfo }).user;
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) {
        res.status(400).json({ error: 'Invalid notebook ID' });
        return;
      }
      const notebook = notebookDb.getById(id, user.id);
      if (!notebook) {
        res.status(404).json({ error: 'Notebook not found' });
        return;
      }
      res.json({ success: true, notebook });
    } catch (error) {
      log.error('Error fetching notebook', { err: error });
      res.status(500).json({ error: 'Failed to fetch notebook' });
    }
  }
);

// Create a new notebook
router.post(
  '/',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const user = (req as Request & { user: UserInfo }).user;
      const { title, content } = req.body as { title?: string; content?: string };
      const notebook = notebookDb.create(user.id, title || 'Untitled', content || '');
      res.status(201).json({ success: true, notebook });
    } catch (error) {
      log.error('Error creating notebook', { err: error });
      res.status(500).json({ error: 'Failed to create notebook' });
    }
  }
);

// Update a notebook
router.put(
  '/:id',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const user = (req as Request & { user: UserInfo }).user;
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) {
        res.status(400).json({ error: 'Invalid notebook ID' });
        return;
      }
      const { title, content } = req.body as { title?: string; content?: string };
      const notebook = notebookDb.update(id, user.id, { title, content });
      if (!notebook) {
        res.status(404).json({ error: 'Notebook not found' });
        return;
      }
      res.json({ success: true, notebook });
    } catch (error) {
      log.error('Error updating notebook', { err: error });
      res.status(500).json({ error: 'Failed to update notebook' });
    }
  }
);

// Delete a notebook
router.delete(
  '/:id',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const user = (req as Request & { user: UserInfo }).user;
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) {
        res.status(400).json({ error: 'Invalid notebook ID' });
        return;
      }
      const deleted = notebookDb.delete(id, user.id);
      if (!deleted) {
        res.status(404).json({ error: 'Notebook not found' });
        return;
      }
      res.json({ success: true });
    } catch (error) {
      log.error('Error deleting notebook', { err: error });
      res.status(500).json({ error: 'Failed to delete notebook' });
    }
  }
);

export default router;
