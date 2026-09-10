import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import express from 'express';
import request from 'supertest';
import { beforeAll, beforeEach, describe, it, expect } from '@jest/globals';

/**
 * Regression: session-share P2-1 — `authenticateShareToken` middleware.
 *
 * Spec: docs/specs/session-share.md §6.1–§6.5 —
 *  - token format /^[0-9a-f]{32}$/ (§6.3)
 *  - 5 拒绝路径 unified 410 (§6.5), 底层 session 缺失 → 404 (§6.3 step 6)
 *  - 正常路径挂 req.shareContext = { token, appSessionId, sharedBy, expiresAt }
 *
 * 使用 test-server 共享的 auth.db —— globalSetup 已跑完 init.sql + migrations.
 * 中间件与 `authenticateToken` 零耦合, 独立测试.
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
const { authenticateShareToken } = await import('@server/middleware/share-auth');

const APP_SESSION_ID = 'test-session-share-mw';

function seedAppSession(): void {
  db.prepare(
    `INSERT OR REPLACE INTO app_sessions
       (app_session_id, project_path, title, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(APP_SESSION_ID, '/tmp/test', 'test', Date.now(), Date.now());
}

function makeApp(): express.Express {
  const app = express();
  app.get(
    '/api/public/present/:token/ping',
    authenticateShareToken,
    (req: express.Request, res: express.Response) => {
      res.json({ ctx: req.shareContext });
    }
  );
  return app;
}

describe('authenticateShareToken middleware (P2-1)', () => {
  beforeAll(() => {
    db.prepare('DELETE FROM session_shares WHERE app_session_id = ?').run(APP_SESSION_ID);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION_ID);
  });

  beforeEach(() => {
    db.prepare('DELETE FROM session_shares WHERE app_session_id = ?').run(APP_SESSION_ID);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION_ID);
    seedAppSession();
  });

  it('POSITIVE: valid active token → 200 + shareContext attached', async () => {
    const now = Date.now();
    const token = 'a'.repeat(32);
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: token,
      created_by: 'alice',
      created_at: now,
      expires_at: now + 86_400_000,
    });

    const res = await request(makeApp()).get(`/api/public/present/${token}/ping`);

    expect(res.status).toBe(200);
    expect(res.body.ctx).toMatchObject({
      token,
      appSessionId: APP_SESSION_ID,
      sharedBy: 'alice',
      expiresAt: now + 86_400_000,
    });
  });

  it('NEG-1: unknown token → 410', async () => {
    const res = await request(makeApp()).get(`/api/public/present/${'z'.repeat(32)}/ping`);
    expect(res.status).toBe(410);
    expect(res.body.ctx).toBeUndefined();
  });

  it('NEG-2: malformed token (non-hex / wrong length) → 410', async () => {
    const res = await request(makeApp()).get(`/api/public/present/not-a-hex-token/ping`);
    expect(res.status).toBe(410);
    expect(res.body.ctx).toBeUndefined();
  });

  it('NEG-3: expired token (expires_at <= now) → 410', async () => {
    const past = Date.now() - 86_400_000;
    const token = 'b'.repeat(32);
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: token,
      created_by: 'alice',
      created_at: past - 86_400_000,
      expires_at: past,
    });

    const res = await request(makeApp()).get(`/api/public/present/${token}/ping`);
    expect(res.status).toBe(410);
    expect(res.body.ctx).toBeUndefined();
  });

  it('NEG-4: revoked token (revoked_at IS NOT NULL) → 410', async () => {
    const now = Date.now();
    const token = 'c'.repeat(32);
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: token,
      created_by: 'alice',
      created_at: now,
      expires_at: now + 86_400_000,
    });
    sessionSharesDb.revoke(APP_SESSION_ID, now);

    const res = await request(makeApp()).get(`/api/public/present/${token}/ping`);
    expect(res.status).toBe(410);
    expect(res.body.ctx).toBeUndefined();
  });

  it('NEG-5: valid active token but underlying app_session gone → 404', async () => {
    const now = Date.now();
    const token = 'd'.repeat(32);
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: token,
      created_by: 'alice',
      created_at: now,
      expires_at: now + 86_400_000,
    });
    // CASCADE clears session_shares when the parent row goes; re-insert to
    // simulate a defensive "dangling row" scenario (§6.3 step 6).
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION_ID);
    db.prepare(
      `INSERT OR REPLACE INTO session_shares
         (share_token, app_session_id, created_by, created_at, expires_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, NULL)`
    ).run(token, APP_SESSION_ID, 'alice', now, now + 86_400_000);

    const res = await request(makeApp()).get(`/api/public/present/${token}/ping`);
    expect(res.status).toBe(404);
    expect(res.body.ctx).toBeUndefined();
  });
});
