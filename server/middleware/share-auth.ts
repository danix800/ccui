/**
 * Public share-link authentication middleware (spec §6).
 *
 * 挂在 `/api/public/present/:token` 前缀之前, 与 `authenticateToken` 零耦合.
 * 校验通过 → 挂 `req.shareContext`, `next()`; 5 类拒绝 → 统一 410 (§6.5).
 * 底层 app_session 缺失 → 404 (§6.3 step 6, 防御 CASCADE 兜底).
 *
 * 判定顺序 (spec §6.3):
 *   1. token 匹配 /^[0-9a-f]{32}$/          否则 → 410
 *   2. findByToken 命中                       否则 → 410
 *   3. revoked_at IS NULL                     否则 → 410
 *   4. expires_at > Date.now() (惰性过期)     否则 → 410
 *   5. underlying app_session 存在            否则 → 404
 *
 * 5 拒绝路径统一 body { error: 'Share link expired or revoked' }; 不区分
 * malformed/not_found/revoked/expired, 避免暴露 token 存在性 / 防枚举 (§6.5).
 */
import { sessionSharesDb } from '@server/database/session-shares';
import appSessionService from '@server/services/app-session-service';
import { createLogger } from '@server/utils/logger';

import type { Request, Response, NextFunction } from 'express';

const log = createLogger(import.meta.url);
const TOKEN_RE = /^[0-9a-f]{32}$/;
const EXPIRED_BODY = { error: 'Share link expired or revoked' };
const NOT_FOUND_BODY = { error: 'Session not found' };

export interface ShareContext {
  token: string;
  appSessionId: string;
  sharedBy: string;
  expiresAt: number;
}

declare module 'express-serve-static-core' {
  interface Request {
    shareContext?: ShareContext;
  }
}

function mask(token: string): string {
  return token.length >= 12 ? `${token.slice(0, 8)}...${token.slice(-4)}` : '<short>';
}

export const authenticateShareToken = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const token = req.params.token;

  if (!token || !TOKEN_RE.test(token)) {
    log.debug('share_denied', { reason: 'malformed', token: token ? mask(token) : null });
    res.status(410).json(EXPIRED_BODY);
    return;
  }

  const row = sessionSharesDb.findByToken(token);
  if (!row) {
    log.debug('share_denied', { reason: 'not_found', token: mask(token) });
    res.status(410).json(EXPIRED_BODY);
    return;
  }

  if (row.revoked_at !== null) {
    log.debug('share_denied', { reason: 'revoked', token: mask(token) });
    res.status(410).json(EXPIRED_BODY);
    return;
  }

  if (row.expires_at <= Date.now()) {
    log.debug('share_denied', { reason: 'expired', token: mask(token) });
    res.status(410).json(EXPIRED_BODY);
    return;
  }

  const session = await appSessionService.getAppSessionById(row.app_session_id);
  if (!session) {
    log.warn('share_dangling_session', { token: mask(token), appSessionId: row.app_session_id });
    res.status(404).json(NOT_FOUND_BODY);
    return;
  }

  req.shareContext = {
    token,
    appSessionId: row.app_session_id,
    sharedBy: row.created_by,
    expiresAt: row.expires_at,
  };
  log.debug('share_accessed', { token: mask(token), appSessionId: row.app_session_id });
  next();
};
