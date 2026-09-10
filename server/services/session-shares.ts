/**
 * Session Shares Service — state-machine wrapper over `sessionSharesDb` repo.
 *
 * Spec: docs/specs/session-share.md §4 (state machine) + §5 (API contracts)
 * Plan: docs/plans/session-share-plan.md P2-4
 *
 * Repo primitives (upsert/renew/rotate/revoke) are stateless: they don't check
 * whether a row exists or its lifecycle status. All state-decision logic lives
 * here so the four transitions specified in §4 are enforced in one place:
 *
 *   Absent   → Active  (create      — new token,   new expires_at)
 *   Active   → Active  (renew       — keep token,  extend expires_at)
 *   Expired  → Active  (reactivate  — keep token,  refresh expires_at)
 *   Revoked  → Active  (rotate      — new token,   clear revoked_at)
 *
 * Explicit `rotate()` forces a token change regardless of current status.
 * `revoke()` is idempotent at both service and repo layer.
 */

import crypto from 'crypto';

import { sessionSharesDb } from '@server/database/session-shares';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

const TOKEN_BYTES = 16; // 32 hex chars — 128-bit entropy (spec §4.2/§5.4/§6.3, matches middleware regex)
const SHARE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (spec §4)

export interface ShareContext {
  token: string;
  appSessionId: string;
  sharedBy: string;
  expiresAt: number;
}

function generateToken(): string {
  return crypto.randomBytes(TOKEN_BYTES).toString('hex');
}

function mask(token: string): string {
  return token.length >= 12 ? `${token.slice(0, 8)}…${token.slice(-4)}` : '<short>';
}

class SessionSharesService {
  /**
   * Idempotent create-or-renew entry point (POST /api/session-share/:id).
   *
   * Decision (§4):
   *   row == null          → create   (new token, new expires_at)
   *   row.revoked_at != NL → rotate   (new token, clear revoked_at)
   *   row.expires_at < now → renew    (keep token, refresh expires_at) — "reactivate"
   *   row.expires_at >= now→ renew    (keep token, extend expires_at)
   */
  createOrRenew(appSessionId: string, userId: string): ShareContext {
    const row = sessionSharesDb.findByAppSession(appSessionId);
    const now = Date.now();
    const nextExpiresAt = now + SHARE_TTL_MS;

    if (row === null) {
      const token = generateToken();
      sessionSharesDb.upsert({
        app_session_id: appSessionId,
        share_token: token,
        created_by: userId,
        created_at: now,
        expires_at: nextExpiresAt,
      });
      log.info('share.create', {
        appSessionId,
        sharedBy: userId,
        token: mask(token),
        expiresAt: nextExpiresAt,
      });
      return { token, appSessionId, sharedBy: userId, expiresAt: nextExpiresAt };
    }

    if (row.revoked_at !== null) {
      // Revoked → Active: MUST rotate the token so the previously-issued (and
      // possibly leaked) token is invalidated. Repo.rotate also clears revoked_at.
      const token = generateToken();
      sessionSharesDb.rotate({
        app_session_id: appSessionId,
        share_token: token,
        expires_at: nextExpiresAt,
      });
      log.info('share.rotate_on_reshare', {
        appSessionId,
        sharedBy: row.created_by,
        oldToken: mask(row.share_token),
        newToken: mask(token),
        expiresAt: nextExpiresAt,
      });
      return {
        token,
        appSessionId,
        sharedBy: row.created_by,
        expiresAt: nextExpiresAt,
      };
    }

    // Active or Expired → Active: keep token, refresh expires_at.
    sessionSharesDb.renew(appSessionId, nextExpiresAt);
    const kind = row.expires_at < now ? 'reactivate' : 'renew';
    log.info(`share.${kind}`, {
      appSessionId,
      sharedBy: row.created_by,
      token: mask(row.share_token),
      oldExpiresAt: row.expires_at,
      newExpiresAt: nextExpiresAt,
    });
    return {
      token: row.share_token,
      appSessionId,
      sharedBy: row.created_by,
      expiresAt: nextExpiresAt,
    };
  }

  /**
   * Explicit token rotation (POST /api/session-share/:id/rotate).
   * Always generates a new token, even on Active row. If no row exists yet,
   * behave equivalently to first-time create (per brief consistency).
   */
  rotate(appSessionId: string, userId: string): ShareContext {
    const row = sessionSharesDb.findByAppSession(appSessionId);
    const now = Date.now();
    const nextExpiresAt = now + SHARE_TTL_MS;

    if (row === null) {
      const token = generateToken();
      sessionSharesDb.upsert({
        app_session_id: appSessionId,
        share_token: token,
        created_by: userId,
        created_at: now,
        expires_at: nextExpiresAt,
      });
      log.info('share.rotate_create', {
        appSessionId,
        sharedBy: userId,
        token: mask(token),
      });
      return { token, appSessionId, sharedBy: userId, expiresAt: nextExpiresAt };
    }

    const token = generateToken();
    sessionSharesDb.rotate({
      app_session_id: appSessionId,
      share_token: token,
      expires_at: nextExpiresAt,
    });
    log.info('share.rotate_explicit', {
      appSessionId,
      sharedBy: row.created_by,
      oldToken: mask(row.share_token),
      newToken: mask(token),
    });
    return {
      token,
      appSessionId,
      sharedBy: row.created_by,
      expiresAt: nextExpiresAt,
    };
  }

  /**
   * Idempotent revoke (DELETE /api/session-share/:id).
   *
   * - No row → no-op (silent).
   * - Already revoked → no-op (silent, preserves original revoked_at).
   * - Active/Expired → set revoked_at = now.
   */
  revoke(appSessionId: string): void {
    const row = sessionSharesDb.findByAppSession(appSessionId);
    if (row === null) {
      log.debug('share.revoke_noop_no_row', { appSessionId });
      return;
    }
    if (row.revoked_at !== null) {
      log.debug('share.revoke_noop_already_revoked', {
        appSessionId,
        revokedAt: row.revoked_at,
      });
      return;
    }
    sessionSharesDb.revoke(appSessionId, Date.now());
    log.info('share.revoke', { appSessionId, token: mask(row.share_token) });
  }

  /**
   * Return the current ShareContext or null if no share row exists.
   * Does NOT filter by revoked/expired state — callers decide.
   */
  getByAppSession(appSessionId: string): ShareContext | null {
    const row = sessionSharesDb.findByAppSession(appSessionId);
    if (row === null) return null;
    return {
      token: row.share_token,
      appSessionId: row.app_session_id,
      sharedBy: row.created_by,
      expiresAt: row.expires_at,
    };
  }
}

export const sessionSharesService = new SessionSharesService();
export default sessionSharesService;
