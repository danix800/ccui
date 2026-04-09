import express from 'express';

import { turnReviewDb } from '@server/database/db';
import { authenticateToken } from '@server/middleware/auth';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, RequestHandler } from 'express';

const log = createLogger(import.meta.url);

const router = express.Router();

// GET /api/turn-reviews/:sessionId — get all reviews for a session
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
      const reviews = turnReviewDb.getBySession(sessionId);
      res.json({ success: true, reviews });
    } catch (error) {
      log.error('Error fetching turn reviews', { err: error });
      res.status(500).json({ error: 'Failed to fetch turn reviews' });
    }
  }
);

// POST /api/turn-reviews/:sessionId/:turnIndex — upsert a review
router.post(
  '/:sessionId/:turnIndex',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { sessionId, turnIndex: turnIndexStr } = req.params;
      const turnIndex = parseInt(turnIndexStr, 10);
      if (!sessionId || isNaN(turnIndex) || turnIndex < 0) {
        res.status(400).json({ error: 'Invalid sessionId or turnIndex' });
        return;
      }

      const { rating, reason } = req.body as { rating?: string; reason?: string };
      if (rating !== 'good' && rating !== 'poor') {
        res.status(400).json({ error: 'Rating must be "good" or "poor"' });
        return;
      }

      const review = turnReviewDb.upsert(sessionId, turnIndex, rating, reason);
      res.json({ success: true, review });
    } catch (error) {
      log.error('Error upserting turn review', { err: error });
      res.status(500).json({ error: 'Failed to save turn review' });
    }
  }
);

// DELETE /api/turn-reviews/:sessionId/:turnIndex — delete a review
router.delete(
  '/:sessionId/:turnIndex',
  authenticateToken as RequestHandler,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { sessionId, turnIndex: turnIndexStr } = req.params;
      const turnIndex = parseInt(turnIndexStr, 10);
      if (!sessionId || isNaN(turnIndex)) {
        res.status(400).json({ error: 'Invalid sessionId or turnIndex' });
        return;
      }
      const deleted = turnReviewDb.delete(sessionId, turnIndex);
      if (!deleted) {
        res.status(404).json({ error: 'Review not found' });
        return;
      }
      res.json({ success: true });
    } catch (error) {
      log.error('Error deleting turn review', { err: error });
      res.status(500).json({ error: 'Failed to delete turn review' });
    }
  }
);

export default router;
