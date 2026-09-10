import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { beforeAll, beforeEach, describe, it, expect } from '@jest/globals';

/**
 * Regression: session-share P1-2 — repository layer for `session_shares`.
 *
 * Spec: docs/specs/session-share.md §4 (数据模型) — 主人对任意 app_session 生成免登公开分享
 * 链接. UNIQUE(app_session_id) 保证一 session 至多一 token (Q7); 生命周期由业务层依据
 * (expires_at, revoked_at) 判定四态 (Never/Active/Expired/Revoked).
 *
 * 本 test 只覆盖 repository 层原语:
 *   - upsert (Never → Active)
 *   - findByToken / findByAppSession
 *   - revoke (Active → Revoked)
 *   - rotate (Revoked → Active with new token)
 *   - renew  (Active/Expired → Active with same token)
 *   - UNIQUE(app_session_id) 阻止直接二次 upsert
 *
 * 使用 test-server 共享的 auth.db —— globalSetup 已跑完 init.sql + migrations,
 * 所以 session_shares 表已存在.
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

const APP_SESSION_ID = 'test-session-share-repo';

function seedAppSession(): void {
  db.prepare(
    `INSERT OR REPLACE INTO app_sessions
       (app_session_id, project_path, title, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(APP_SESSION_ID, '/tmp/test', 'test', Date.now(), Date.now());
}

describe('session-shares repo (P1-2)', () => {
  beforeAll(() => {
    // Guarantee a clean slate even if a prior test aborted mid-run.
    db.prepare('DELETE FROM session_shares WHERE app_session_id = ?').run(APP_SESSION_ID);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION_ID);
  });

  beforeEach(() => {
    db.prepare('DELETE FROM session_shares WHERE app_session_id = ?').run(APP_SESSION_ID);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION_ID);
    seedAppSession();
  });

  it('upsert inserts new share row (Never → Active)', () => {
    const now = 1_700_000_000_000;
    const token = 'a1'.repeat(16);
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: token,
      created_by: 'alice',
      created_at: now,
      expires_at: now + 7 * 86_400_000,
    });
    const row = sessionSharesDb.findByAppSession(APP_SESSION_ID);
    expect(row?.share_token).toBe(token);
    expect(row?.revoked_at).toBeNull();
    expect(row?.created_by).toBe('alice');
    expect(row?.created_at).toBe(now);
  });

  it('findByToken hits when Active', () => {
    const now = Date.now();
    const token = 'b1'.repeat(16);
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: token,
      created_by: 'alice',
      created_at: now,
      expires_at: now + 7 * 86_400_000,
    });
    expect(sessionSharesDb.findByToken(token)?.app_session_id).toBe(APP_SESSION_ID);
  });

  it('findByToken returns null for unknown token', () => {
    expect(sessionSharesDb.findByToken('nonexistent-token')).toBeNull();
  });

  it('findByAppSession returns null when never shared', () => {
    expect(sessionSharesDb.findByAppSession(APP_SESSION_ID)).toBeNull();
  });

  it('revoke sets revoked_at', () => {
    const now = Date.now();
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: 'c1'.repeat(16),
      created_by: 'alice',
      created_at: now,
      expires_at: now + 7 * 86_400_000,
    });
    sessionSharesDb.revoke(APP_SESSION_ID, now + 1000);
    const row = sessionSharesDb.findByAppSession(APP_SESSION_ID);
    expect(row?.revoked_at).toBe(now + 1000);
  });

  it('rotate replaces token (Revoked → Active)', () => {
    const now = Date.now();
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: 'd1'.repeat(16),
      created_by: 'alice',
      created_at: now,
      expires_at: now + 7 * 86_400_000,
    });
    sessionSharesDb.revoke(APP_SESSION_ID, now + 1000);
    sessionSharesDb.rotate({
      app_session_id: APP_SESSION_ID,
      share_token: 'e1'.repeat(16),
      expires_at: now + 8 * 86_400_000,
    });
    const row = sessionSharesDb.findByAppSession(APP_SESSION_ID);
    expect(row?.share_token).toBe('e1'.repeat(16));
    expect(row?.revoked_at).toBeNull();
    expect(row?.expires_at).toBe(now + 8 * 86_400_000);
  });

  it('renew extends expires_at, keeps token', () => {
    const now = Date.now();
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: 'f1'.repeat(16),
      created_by: 'alice',
      created_at: now,
      expires_at: now + 7 * 86_400_000,
    });
    sessionSharesDb.renew(APP_SESSION_ID, now + 14 * 86_400_000);
    const row = sessionSharesDb.findByAppSession(APP_SESSION_ID);
    expect(row?.share_token).toBe('f1'.repeat(16));
    expect(row?.expires_at).toBe(now + 14 * 86_400_000);
    expect(row?.revoked_at).toBeNull();
  });

  it('UNIQUE(app_session_id) prevents duplicate rows via direct upsert', () => {
    const now = Date.now();
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: 'g1'.repeat(16),
      created_by: 'alice',
      created_at: now,
      expires_at: now + 7 * 86_400_000,
    });
    // 业务层若已存在应使用 rotate/renew; 直接二次 upsert 必须被 UNIQUE 挡住.
    expect(() =>
      sessionSharesDb.upsert({
        app_session_id: APP_SESSION_ID,
        share_token: 'h1'.repeat(16),
        created_by: 'alice',
        created_at: now,
        expires_at: now + 7 * 86_400_000,
      })
    ).toThrow();
  });
});
