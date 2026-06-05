// server/routes/inbox.ts
//
// S6 spec §4 — REST surface for the Inbox.

import express from 'express';

import { masterMessagesDb } from '@server/database/master-messages';
import { userDb } from '@server/database/users';
import { broadcastInboxToAll, notifyUserMarkedSeen } from '@server/index/ws-inbox-handler';
import { authenticateToken } from '@server/middleware/auth';
import { buildInboxSnapshotForUser, queryInboxHistoryPage } from '@server/services/inbox/snapshot';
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

// §4.2 — history pagination.
router.get('/history', (req, res) => {
  try {
    const userId = (req as express.Request & { user?: { id?: number } }).user?.id;
    if (typeof userId !== 'number') {
      res.status(401).json({ error: 'unauthorized', message: 'No user on request' });
      return;
    }
    const cursorRaw = typeof req.query.cursor === 'string' ? req.query.cursor : null;
    let cursor: number | null = null;
    if (cursorRaw !== null && cursorRaw.length > 0) {
      const parsed = Number(cursorRaw);
      if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
        res.status(400).json({ error: 'bad_cursor', message: 'cursor must be a numeric id' });
        return;
      }
      cursor = parsed;
    }
    const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 50;
    const page = queryInboxHistoryPage(userId, cursor, limit);
    res.json(page);
  } catch (err) {
    log.error('inbox.rest: GET /history failed', { err });
    res.status(500).json({ error: 'internal_error', message: 'history_failed' });
  }
});

// §4.3 — handle.
router.post('/:id/handle', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'bad_request', message: 'id must be a positive integer' });
    return;
  }
  const row = masterMessagesDb.getMessage(id);
  if (!row) {
    res.status(404).json({ error: 'not_found', message: `no message id=${id}` });
    return;
  }
  if (row.status !== 'handled' && row.status !== 'dismissed') {
    masterMessagesDb.markHandled(id, 'inbox-ui', null);
    try {
      broadcastInboxToAll();
    } catch (err) {
      log.warn('inbox.rest: broadcast after handle failed', { err });
    }
  }
  res.json({ ok: true, new_status: 'handled' });
});

// §4.4 — dismiss.
router.post('/:id/dismiss', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'bad_request', message: 'id must be a positive integer' });
    return;
  }
  const row = masterMessagesDb.getMessage(id);
  if (!row) {
    res.status(404).json({ error: 'not_found', message: `no message id=${id}` });
    return;
  }
  if (row.status !== 'handled' && row.status !== 'dismissed') {
    masterMessagesDb.dismissMessage(id, 'inbox-ui', null);
    try {
      broadcastInboxToAll();
    } catch (err) {
      log.warn('inbox.rest: broadcast after dismiss failed', { err });
    }
  }
  res.json({ ok: true, new_status: 'dismissed' });
});

// §4.5 — mark-seen.
router.post('/mark-seen', (req, res) => {
  const userId = (req as express.Request & { user?: { id?: number } }).user?.id;
  if (typeof userId !== 'number') {
    res.status(401).json({ error: 'unauthorized', message: 'No user on request' });
    return;
  }
  const nowMs = Date.now();
  userDb.updateInboxLastVisited(userId, nowMs);
  try {
    notifyUserMarkedSeen(userId);
  } catch (err) {
    log.warn('inbox.rest: notify after mark-seen failed', { err });
  }
  res.json({ ok: true, last_visited_at: nowMs });
});

export default router;
