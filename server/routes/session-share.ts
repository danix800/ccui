/**
 * Session Share — Owner Routes (spec §5.1–5.4, brief P2-5).
 *
 * All endpoints protected by `authenticateToken`. Under `/api/session-share`.
 *
 *   POST   /:appSessionId          → create-or-renew (state-machine driven)
 *   POST   /:appSessionId/rotate   → explicit token rotation
 *   DELETE /:appSessionId          → revoke (idempotent)
 *   GET    /:appSessionId          → read current share context (or 404 if none)
 *
 * Response shape for create/rotate/get:
 *   { shareUrl, token, expiresAt }
 *
 * shareUrl 由请求头 protocol+host 拼接 `/share/:token` (前端路由). MVP 不依赖
 * 单独 env 变量, 避免部署硬耦合.
 *
 * Ownership: 按 spec §5.5, `app_sessions` 无 user_id 列, MVP 不做 per-user
 * ownership; `authenticateToken` 已能保证只有登录用户可管理分享.
 * 兜底: 若 app_session 不存在 → 404 (防止对不存在的会话建 orphan share).
 *
 * State machine 全部委托 `sessionSharesService` (spec §4 / P2-4).
 */
import express from 'express';

import { authenticateToken } from '@server/middleware/auth';
import appSessionService from '@server/services/app-session-service';
import { sessionSharesService } from '@server/services/session-shares';
import { createLogger } from '@server/utils/logger';

import type { ShareContext } from '@server/services/session-shares';
import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);

const router = express.Router();

router.use(authenticateToken);

function toShareUrl(req: Request, token: string): string {
  const proto = req.protocol;
  const host = req.get('host') ?? 'localhost';
  return `${proto}://${host}/share/${token}`;
}

function toResponsePayload(
  req: Request,
  ctx: ShareContext
): {
  shareUrl: string;
  token: string;
  expiresAt: number;
} {
  return {
    shareUrl: toShareUrl(req, ctx.token),
    token: ctx.token,
    expiresAt: ctx.expiresAt,
  };
}

/**
 * Small helper: verify the underlying app_session exists.
 * Returns true if the caller should continue; false if response was already sent.
 */
async function ensureSessionExists(appSessionId: string, res: Response): Promise<boolean> {
  const session = await appSessionService.getAppSessionById(appSessionId);
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return false;
  }
  return true;
}

function getUserId(req: Request): string {
  return req.user?.username ?? String(req.user?.id ?? 'unknown');
}

// POST /:appSessionId — create or renew (state-machine driven).
router.post('/:appSessionId', async (req: Request, res: Response) => {
  try {
    const { appSessionId } = req.params as { appSessionId: string };
    if (!(await ensureSessionExists(appSessionId, res))) return;

    const userId = getUserId(req);
    const ctx = sessionSharesService.createOrRenew(appSessionId, userId);
    log.info('share.owner_create_or_renew', {
      appSessionId,
      by: userId,
      expiresAt: ctx.expiresAt,
    });
    res.json(toResponsePayload(req, ctx));
  } catch (err) {
    log.error('share.owner_create_or_renew_failed', { err });
    res.status(500).json({ error: 'Failed to create share link' });
  }
});

// POST /:appSessionId/rotate — explicit rotation (always new token).
router.post('/:appSessionId/rotate', async (req: Request, res: Response) => {
  try {
    const { appSessionId } = req.params as { appSessionId: string };
    if (!(await ensureSessionExists(appSessionId, res))) return;

    const userId = getUserId(req);
    const ctx = sessionSharesService.rotate(appSessionId, userId);
    log.info('share.owner_rotate', { appSessionId, by: userId });
    res.json(toResponsePayload(req, ctx));
  } catch (err) {
    log.error('share.owner_rotate_failed', { err });
    res.status(500).json({ error: 'Failed to rotate share link' });
  }
});

// DELETE /:appSessionId — revoke (idempotent).
router.delete('/:appSessionId', async (req: Request, res: Response) => {
  try {
    const { appSessionId } = req.params as { appSessionId: string };
    // Revoke is idempotent even when the row does not exist, so we DO NOT
    // check `ensureSessionExists` here — front-end may DELETE eagerly.
    sessionSharesService.revoke(appSessionId);
    log.info('share.owner_revoke', { appSessionId, by: getUserId(req) });
    res.json({ success: true });
  } catch (err) {
    log.error('share.owner_revoke_failed', { err });
    res.status(500).json({ error: 'Failed to revoke share link' });
  }
});

// GET /:appSessionId — read current share context, 404 if none.
router.get('/:appSessionId', async (req: Request, res: Response) => {
  try {
    const { appSessionId } = req.params as { appSessionId: string };
    const ctx = sessionSharesService.getByAppSession(appSessionId);
    if (!ctx) {
      res.status(404).json({ error: 'No share link for this session' });
      return;
    }
    res.json(toResponsePayload(req, ctx));
  } catch (err) {
    log.error('share.owner_get_failed', { err });
    res.status(500).json({ error: 'Failed to read share link' });
  }
});

export default router;
