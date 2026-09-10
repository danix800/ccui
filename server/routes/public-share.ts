/**
 * Session Share — Public Routes (spec §6, brief P2-5).
 *
 * Mounted at `/api/public/share`. Uses ONLY `authenticateShareToken`;
 * `authenticateToken` (owner JWT) is intentionally NOT wired here — public
 * viewers do not have an account.
 *
 *   GET /:token/session → { app_session_id, shared_by, expires_at, session_metadata }
 *
 * All rejection paths (malformed / not-found / revoked / expired) collapse into
 * a single 410 body inside the middleware (spec §6.5 — prevent token
 * enumeration). Dangling-session guard yields 404 (spec §6.3 step 6).
 *
 * `session_metadata` 只暴露公共安全字段 (project_path/title/summary/created_at
 * /last_activity/message_count/model). 敏感字段 (provider_session_id 内部标识)
 * 及登录用户身份 (created_by) 已由 middleware 屏蔽.
 */
import express from 'express';

import { authenticateShareToken } from '@server/middleware/share-auth';
import appSessionService from '@server/services/app-session-service';
import { createLogger } from '@server/utils/logger';

import type { DbAppSessionRow } from '@server/database/app-sessions';
import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);

const router = express.Router();

interface PublicSessionMetadata {
  project_path: string;
  title: string | null;
  summary: string | null;
  created_at: string;
  last_activity: string;
  message_count: number;
  model: string | null;
}

function toPublicMetadata(row: DbAppSessionRow): PublicSessionMetadata {
  return {
    project_path: row.project_path,
    title: row.title ?? null,
    summary: row.summary ?? null,
    created_at: row.created_at,
    last_activity: row.last_activity,
    message_count: row.message_count,
    model: row.model ?? null,
  };
}

// GET /:token/session — public read of shared session metadata.
router.get(
  '/:token/session',
  authenticateShareToken,
  async (req: Request, res: Response): Promise<void> => {
    const ctx = req.shareContext;
    // Middleware guarantees ctx is set on 200; defensive check for TS.
    if (!ctx) {
      log.error('share_public_missing_context');
      res.status(500).json({ error: 'Internal error' });
      return;
    }

    // Middleware already verified the underlying app_session exists, but we
    // re-fetch here to get the full row for the response body. In the rare
    // race where the session is deleted between middleware and handler, treat
    // as 404 (same as middleware step 6).
    const session = await appSessionService.getAppSessionById(ctx.appSessionId);
    if (!session) {
      log.warn('share_public_dangling_after_middleware', { appSessionId: ctx.appSessionId });
      res.status(404).json({ error: 'Session not found' });
      return;
    }

    res.json({
      app_session_id: ctx.appSessionId,
      shared_by: ctx.sharedBy,
      expires_at: ctx.expiresAt,
      session_metadata: toPublicMetadata(session),
    });
  }
);

export default router;
