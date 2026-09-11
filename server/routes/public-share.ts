/**
 * Session Share — Public Routes (spec §6, brief P2-5).
 *
 * Mounted at `/api/public/share`. Uses ONLY `authenticateShareToken`;
 * `authenticateToken` (owner JWT) is intentionally NOT wired here — public
 * viewers do not have an account.
 *
 *   GET /:token/session → { app_session_id, shared_by, expires_at, session_metadata, messages }
 *
 * All rejection paths (malformed / not-found / revoked / expired) collapse into
 * a single 410 body inside the middleware (spec §6.5 — prevent token
 * enumeration). Dangling-session guard yields 404 (spec §6.3 step 6).
 *
 * `session_metadata` 只暴露公共安全字段 (project_path/title/summary/created_at
 * /last_activity/message_count/model). 敏感字段 (provider_session_id 内部标识)
 * 及登录用户身份 (created_by) 已由 middleware 屏蔽.
 *
 * `messages` (Heal-1): the full transcript so the anonymous viewer can mount
 * `<PresentationOverlay>` and render the conversation. We prefer the provider
 * JSONL (via messageService), and fall back to the app-side message_index
 * mirror when the provider file is missing/broken. Both paths surface the
 * same shape as the authenticated `/api/projects/:name/sessions/:id/messages`
 * endpoint — arrays of `{ id?, message: { role, content }, timestamp?, session_id? }`
 * — so the client-side normaliser can process them uniformly.
 */
import express from 'express';

import { messageIndexDb } from '@server/database/sessions';
import { authenticateShareToken } from '@server/middleware/share-auth';
import appSessionService from '@server/services/app-session-service';
import messageService from '@server/services/message-service';
import { createLogger } from '@server/utils/logger';
import { pathToProjectName } from '@shared/utils/project-name';

import type { DbAppSessionRow } from '@server/database/app-sessions';
import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);

const router = express.Router();

const MAX_PUBLIC_MESSAGES = 500;

interface PublicSessionMetadata {
  project_path: string;
  title: string | null;
  summary: string | null;
  created_at: string;
  last_activity: string;
  message_count: number;
  model: string | null;
}

/**
 * Shape of a message entry returned by the public route. Deliberately a
 * structural subset of the authenticated `/api/projects/:name/sessions/:id/messages`
 * response so the frontend adapter can consume both without branching.
 */
export interface PublicShareMessage {
  id?: string;
  message?: { role?: string; content?: unknown };
  role?: string;
  content?: unknown;
  timestamp?: string;
  session_id?: string;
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

function loadFromIndexMirror(sessionKey: string): PublicShareMessage[] {
  const result = messageIndexDb.getMessagesBySession(sessionKey, {
    limit: MAX_PUBLIC_MESSAGES,
    offset: 0,
  });
  return result.messages.map((msg) => ({
    id: msg.message_id,
    message: { role: msg.role, content: msg.content },
    timestamp: msg.created_at,
    session_id: sessionKey,
  }));
}

async function loadPublicMessages(
  session: DbAppSessionRow,
  appSessionId: string
): Promise<PublicShareMessage[]> {
  // Preferred: provider JSONL via messageService — matches the authenticated
  // route's source of truth and picks up tool-use structure the app-index
  // mirror lacks.
  if (session.provider_session_id) {
    try {
      const projectName = pathToProjectName(session.project_path);
      const providerResult = await messageService.getMessages(session.provider_session_id, {
        projectName,
        projectPath: session.project_path,
        limit: MAX_PUBLIC_MESSAGES,
        offset: 0,
        provider: session.provider || 'claude',
      });
      if (Array.isArray(providerResult.messages) && providerResult.messages.length > 0) {
        return providerResult.messages.map((msg) => ({
          ...(msg as PublicShareMessage),
          session_id: appSessionId,
        }));
      }
      // Empty provider result → try app-index mirror before giving up.
      log.debug('share_public_provider_empty_fallback', {
        appSessionId,
        providerSessionId: session.provider_session_id,
      });
    } catch (err) {
      // JSONL missing or malformed is expected for test-only sessions; fall through.
      log.warn('share_public_provider_load_failed', {
        appSessionId,
        providerSessionId: session.provider_session_id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Fallback: app-side message_index mirror, keyed by provider_session_id when
  // available (that's what the writers use). If the provider is not bound yet,
  // we have no messages to surface.
  const indexKey = session.provider_session_id;
  if (!indexKey) {
    return [];
  }
  try {
    return loadFromIndexMirror(indexKey);
  } catch (err) {
    log.warn('share_public_index_load_failed', {
      appSessionId,
      error: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
}

// GET /:token/session — public read of shared session metadata + transcript.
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

    const messages = await loadPublicMessages(session, ctx.appSessionId);
    log.debug('share_public_messages_loaded', {
      appSessionId: ctx.appSessionId,
      count: messages.length,
    });

    res.json({
      app_session_id: ctx.appSessionId,
      shared_by: ctx.sharedBy,
      expires_at: ctx.expiresAt,
      session_metadata: toPublicMetadata(session),
      messages,
    });
  }
);

export default router;
