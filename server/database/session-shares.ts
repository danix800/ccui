/**
 * Session Share repository (spec docs/specs/session-share.md §4).
 *
 * 一行 = 一个 app_session 的当前分享记录 (UNIQUE(app_session_id), Q7).
 *
 * 生命周期 4 态 (Never/Active/Expired/Revoked) 由业务层依据
 * (expires_at, revoked_at) 判定; 本模块只暴露 CRUD 原语:
 *   upsert    — Never → Active
 *   findByToken / findByAppSession — 只读查询
 *   revoke    — Active → Revoked (set revoked_at)
 *   rotate    — Revoked → Active (替换 token + 新 expires_at + 清 revoked_at)
 *   renew     — Active/Expired → Active (保留 token, 只改 expires_at, 清 revoked_at, Q8)
 * 不做状态机决策 (交给 service 层 authenticate/authorize).
 */
import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export interface SessionShareRow {
  share_token: string;
  app_session_id: string;
  created_by: string;
  created_at: number;
  expires_at: number;
  revoked_at: number | null;
}

interface UpsertArgs {
  app_session_id: string;
  share_token: string;
  created_by: string;
  created_at: number;
  expires_at: number;
}

interface RotateArgs {
  app_session_id: string;
  share_token: string;
  expires_at: number;
}

export const sessionSharesDb = {
  findByToken(token: string): SessionShareRow | null {
    const row = db.prepare('SELECT * FROM session_shares WHERE share_token = ?').get(token) as
      | SessionShareRow
      | undefined;
    return row ?? null;
  },

  findByAppSession(appSessionId: string): SessionShareRow | null {
    const row = db
      .prepare('SELECT * FROM session_shares WHERE app_session_id = ?')
      .get(appSessionId) as SessionShareRow | undefined;
    return row ?? null;
  },

  /**
   * Never → Active. 直接 INSERT; UNIQUE(app_session_id) 违反时抛错.
   * 业务层若已存在 row 应改用 rotate/renew.
   */
  upsert(args: UpsertArgs): void {
    log.debug('upsert', { app_session_id: args.app_session_id });
    db.prepare(
      `INSERT INTO session_shares
         (share_token, app_session_id, created_by, created_at, expires_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, NULL)`
    ).run(args.share_token, args.app_session_id, args.created_by, args.created_at, args.expires_at);
  },

  /**
   * Active/Expired → Active — 保留 token, 只改 expires_at, 清 revoked_at (Q8 复用/续期).
   */
  renew(appSessionId: string, expiresAt: number): void {
    log.debug('renew', { app_session_id: appSessionId, expiresAt });
    db.prepare(
      `UPDATE session_shares
          SET expires_at = ?, revoked_at = NULL
        WHERE app_session_id = ?`
    ).run(expiresAt, appSessionId);
  },

  /**
   * Revoked → Active — 替换 token + 新 expires_at + 清 revoked_at.
   */
  rotate(args: RotateArgs): void {
    log.debug('rotate', { app_session_id: args.app_session_id });
    db.prepare(
      `UPDATE session_shares
          SET share_token = ?, expires_at = ?, revoked_at = NULL
        WHERE app_session_id = ?`
    ).run(args.share_token, args.expires_at, args.app_session_id);
  },

  /**
   * Active → Revoked. 幂等: 已 revoked 的 row 不再改动 (revoked_at IS NULL guard).
   */
  revoke(appSessionId: string, revokedAt: number): void {
    log.debug('revoke', { app_session_id: appSessionId });
    db.prepare(
      `UPDATE session_shares
          SET revoked_at = ?
        WHERE app_session_id = ? AND revoked_at IS NULL`
    ).run(revokedAt, appSessionId);
  },
};
