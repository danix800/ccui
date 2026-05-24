import express from 'express';

import { bookmarkDb } from '@server/database/db';
import { authenticateToken } from '@server/middleware/auth';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, RequestHandler } from 'express';

const log = createLogger(import.meta.url);

const router = express.Router();

// GET /api/bookmarks/:sessionId — get all bookmarks for a session
router.get(
  '/:sessionId',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { sessionId } = req.params;
      if (!sessionId) {
        res.status(400).json({ error: 'Missing sessionId' });
        return;
      }
      const bookmarks = bookmarkDb.getBySession(sessionId);
      res.json({ success: true, bookmarks });
    } catch (error) {
      log.error('Error fetching bookmarks', { err: error });
      res.status(500).json({ error: 'Failed to fetch bookmarks' });
    }
  }
);

// POST /api/bookmarks/:sessionId/:messageId — toggle a bookmark
router.post(
  '/:sessionId/:messageId',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { sessionId, messageId } = req.params;
      if (!sessionId || !messageId) {
        res.status(400).json({ error: 'Missing sessionId or messageId' });
        return;
      }

      const result = bookmarkDb.toggle(sessionId, messageId);
      res.json({ success: true, action: result.action, bookmark: result.bookmark });
    } catch (error) {
      log.error('Error toggling bookmark', { err: error });
      res.status(500).json({ error: 'Failed to toggle bookmark' });
    }
  }
);

// DELETE /api/bookmarks/:sessionId/:messageId — delete a bookmark
router.delete(
  '/:sessionId/:messageId',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { sessionId, messageId } = req.params;
      if (!sessionId || !messageId) {
        res.status(400).json({ error: 'Missing sessionId or messageId' });
        return;
      }
      const deleted = bookmarkDb.delete(sessionId, messageId);
      if (!deleted) {
        res.status(404).json({ error: 'Bookmark not found' });
        return;
      }
      res.json({ success: true });
    } catch (error) {
      log.error('Error deleting bookmark', { err: error });
      res.status(500).json({ error: 'Failed to delete bookmark' });
    }
  }
);

export default router;
