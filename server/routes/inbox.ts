// server/routes/inbox.ts
//
// S6 spec §4 — REST surface for the Inbox.

import express from 'express';

import { authenticateToken } from '@server/middleware/auth';
import { buildInboxSnapshotForUser } from '@server/services/inbox/snapshot';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

const router = express.Router();

router.use(authenticateToken);

// §4.1 — full active snapshot.
router.get('/active', (req, res) => {
  try {
    const userId = (req as express.Request & { user?: { id?: number } }).user?.id;
    if (typeof userId !== 'number') {
      res.status(401).json({ error: 'unauthorized', message: 'No user on request' });
      return;
    }
    const snapshot = buildInboxSnapshotForUser(userId);
    res.json({ snapshot });
  } catch (err) {
    log.error('inbox.rest: GET /active failed', { err });
    res.status(500).json({ error: 'internal_error', message: 'snapshot_failed' });
  }
});

export default router;
