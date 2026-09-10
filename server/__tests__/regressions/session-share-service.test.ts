import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { beforeAll, beforeEach, describe, it, expect } from '@jest/globals';

/**
 * Regression: session-share P2-3 — service state machine.
 *
 * Spec: docs/specs/session-share.md §4 (POST behavior) + §5 (state machine).
 *
 * Service 层承担 spec §4 的四态决策 (Never/Active/Expired/Revoked) → 单一
 * `createOrRenew` 入口. Repo 原语 (upsert/renew/rotate/revoke) 无状态检查,
 * 全部 semantic gap 由 service 层兜底 (参考 G1 Evaluator 标注的三处 gap).
 *
 * 6 条测试覆盖:
 *  1. Absent → Active (create)      — 首次分享: 新 token + expires_at
 *  2. Active → Active (renew)       — 保持 token, 延长 expires_at
 *  3. Expired → Active (reactivate) — 保持 token, 更新 expires_at (清除过期)
 *  4. Revoked → Active (rotate)     — 新 token (!= 旧), revoked_at 清空
 *  5. revoke 幂等                    — no-row + revoke = no-op; 已 revoked = no-op
 *  6. explicit rotate                — Active + rotate() → 新 token (!= 旧)
 *
 * 断言直接查表 (better-sqlite3), 不 mock repo.
 * 使用 test-server 共享的 auth.db —— globalSetup 已跑完 init.sql + migrations.
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

// Dynamic imports so DATABASE_PATH takes effect before connection.ts opens the DB.
const { db } = await import('@server/database/connection');
const { sessionSharesDb } = await import('@server/database/session-shares');
const { sessionSharesService } = await import('@server/services/session-shares');

const APP_SESSION_ID = 'test-session-share-service';
const USER = 'alice';
const TOKEN_RE = /^[0-9a-f]{32}$/;

function seedAppSession(): void {
  db.prepare(
    `INSERT OR REPLACE INTO app_sessions
       (app_session_id, project_path, title, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(APP_SESSION_ID, '/tmp/test', 'test', Date.now(), Date.now());
}

describe('sessionSharesService state machine (P2-3)', () => {
  beforeAll(() => {
    db.prepare('DELETE FROM session_shares WHERE app_session_id = ?').run(APP_SESSION_ID);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION_ID);
  });

  beforeEach(() => {
    db.prepare('DELETE FROM session_shares WHERE app_session_id = ?').run(APP_SESSION_ID);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION_ID);
    seedAppSession();
  });

  it('1. Absent → Active (create): first share → new token + future expires_at', () => {
    const before = Date.now();
    const ctx = sessionSharesService.createOrRenew(APP_SESSION_ID, USER);

    // Returned ShareContext shape
    expect(ctx.appSessionId).toBe(APP_SESSION_ID);
    expect(ctx.sharedBy).toBe(USER);
    expect(ctx.token).toMatch(TOKEN_RE);
    expect(ctx.expiresAt).toBeGreaterThan(before);

    // DB row exists, revoked_at NULL, token/expires_at match returned ctx
    const row = sessionSharesDb.findByAppSession(APP_SESSION_ID);
    expect(row).not.toBeNull();
    expect(row?.share_token).toBe(ctx.token);
    expect(row?.expires_at).toBe(ctx.expiresAt);
    expect(row?.revoked_at).toBeNull();
    expect(row?.created_by).toBe(USER);
  });

  it('2. Active → Active (renew): keeps token, extends expires_at', () => {
    // Seed active row that expires in 1 day
    const now = Date.now();
    const originalToken = 'a0'.repeat(16);
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: originalToken,
      created_by: USER,
      created_at: now,
      expires_at: now + 86_400_000, // 1 day
    });

    const ctx = sessionSharesService.createOrRenew(APP_SESSION_ID, USER);

    // Token must be preserved
    expect(ctx.token).toBe(originalToken);
    // expires_at extended past the seeded 1-day expiry (7d window > 1d)
    expect(ctx.expiresAt).toBeGreaterThan(now + 86_400_000);

    const row = sessionSharesDb.findByAppSession(APP_SESSION_ID);
    expect(row?.share_token).toBe(originalToken);
    expect(row?.expires_at).toBe(ctx.expiresAt);
    expect(row?.revoked_at).toBeNull();
  });

  it('3. Expired → Active (reactivate): keeps token, clears expiry', () => {
    // Seed expired row (expires_at in past)
    const past = Date.now() - 10 * 86_400_000; // 10d ago
    const originalToken = 'b0'.repeat(16);
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: originalToken,
      created_by: USER,
      created_at: past,
      expires_at: past + 86_400_000, // still in past
    });

    const beforeCall = Date.now();
    const ctx = sessionSharesService.createOrRenew(APP_SESSION_ID, USER);

    // Token preserved (reactivate, not rotate — revoked_at was NULL)
    expect(ctx.token).toBe(originalToken);
    // expires_at is now in the future
    expect(ctx.expiresAt).toBeGreaterThan(beforeCall);

    const row = sessionSharesDb.findByAppSession(APP_SESSION_ID);
    expect(row?.share_token).toBe(originalToken);
    expect(row?.expires_at).toBeGreaterThan(beforeCall);
    expect(row?.revoked_at).toBeNull();
  });

  it('4. Revoked → Active (rotate on re-share): new token, revoked_at cleared', () => {
    // Seed row + revoke it
    const now = Date.now();
    const originalToken = 'c0'.repeat(16);
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: originalToken,
      created_by: USER,
      created_at: now,
      expires_at: now + 86_400_000,
    });
    sessionSharesDb.revoke(APP_SESSION_ID, now + 1000);
    // Sanity: row now has revoked_at set
    expect(sessionSharesDb.findByAppSession(APP_SESSION_ID)?.revoked_at).not.toBeNull();

    const ctx = sessionSharesService.createOrRenew(APP_SESSION_ID, USER);

    // Rotate: new token strictly != old, valid hex
    expect(ctx.token).not.toBe(originalToken);
    expect(ctx.token).toMatch(TOKEN_RE);

    const row = sessionSharesDb.findByAppSession(APP_SESSION_ID);
    expect(row?.share_token).toBe(ctx.token);
    expect(row?.share_token).not.toBe(originalToken);
    expect(row?.revoked_at).toBeNull();
    expect(row?.expires_at).toBe(ctx.expiresAt);
    expect(row?.expires_at).toBeGreaterThan(Date.now() - 1000);
  });

  it('5. revoke idempotent: no-row + revoke = no-op; already-revoked + revoke = no-op', () => {
    // No row exists yet
    expect(sessionSharesDb.findByAppSession(APP_SESSION_ID)).toBeNull();
    expect(() => sessionSharesService.revoke(APP_SESSION_ID)).not.toThrow();
    // Still no row (no accidental insert)
    expect(sessionSharesDb.findByAppSession(APP_SESSION_ID)).toBeNull();

    // Seed active + first revoke transitions Active → Revoked
    const now = Date.now();
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: 'd0'.repeat(16),
      created_by: USER,
      created_at: now,
      expires_at: now + 86_400_000,
    });
    expect(() => sessionSharesService.revoke(APP_SESSION_ID)).not.toThrow();
    const rowAfterFirst = sessionSharesDb.findByAppSession(APP_SESSION_ID);
    expect(rowAfterFirst?.revoked_at).not.toBeNull();
    const revokedAtSnapshot = rowAfterFirst?.revoked_at;

    // Second revoke on already-revoked row should not throw and not change revoked_at
    expect(() => sessionSharesService.revoke(APP_SESSION_ID)).not.toThrow();
    const rowAfterSecond = sessionSharesDb.findByAppSession(APP_SESSION_ID);
    expect(rowAfterSecond?.revoked_at).toBe(revokedAtSnapshot);
  });

  it('6. explicit rotate on Active: new token != old, revoked_at NULL', () => {
    const now = Date.now();
    const originalToken = 'e0'.repeat(16);
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: originalToken,
      created_by: USER,
      created_at: now,
      expires_at: now + 86_400_000,
    });

    const ctx = sessionSharesService.rotate(APP_SESSION_ID, USER);

    // Explicit rotate: token must change
    expect(ctx.token).not.toBe(originalToken);
    expect(ctx.token).toMatch(TOKEN_RE);
    expect(ctx.appSessionId).toBe(APP_SESSION_ID);
    expect(ctx.sharedBy).toBe(USER);

    const row = sessionSharesDb.findByAppSession(APP_SESSION_ID);
    expect(row?.share_token).toBe(ctx.token);
    expect(row?.share_token).not.toBe(originalToken);
    expect(row?.revoked_at).toBeNull();
    expect(row?.expires_at).toBe(ctx.expiresAt);
  });
});
