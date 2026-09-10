import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { beforeAll, beforeEach, describe, it, expect } from '@jest/globals';
import express from 'express';
import request from 'supertest';

/**
 * Regression (P2-heal): token-length parity across service ↔ middleware.
 *
 * G2 landed with `TOKEN_BYTES = 32` in `session-shares.ts` (→ 64 hex chars)
 * while `share-auth.ts` regex only accepts 32 hex chars, so every share
 * created via `createOrRenew()` was rejected 410 by the middleware.
 *
 * This test drives the fix end-to-end:
 *   1. service creates a share → assert token matches /^[0-9a-f]{32}$/
 *   2. mount `authenticateShareToken` in front of a dummy handler →
 *      the exact token issued by the service MUST pass through with 200.
 *
 * Spec refs: §4.2 (token generation), §5.4 (128-bit entropy), §6.3 (32 hex regex).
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
const { sessionSharesService } = await import('@server/services/session-shares');
const { authenticateShareToken } = await import('@server/middleware/share-auth');

const APP_SESSION_ID = 'test-session-share-e2e-token-length';
const USER_ID = 'alice';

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
    '/x/:token',
    authenticateShareToken,
    (req: express.Request, res: express.Response) => {
      res.json({ ok: true, ctx: req.shareContext });
    }
  );
  return app;
}

describe('session-share E2E (P2-heal): service ↔ middleware token-length parity', () => {
  beforeAll(() => {
    db.prepare('DELETE FROM session_shares WHERE app_session_id = ?').run(APP_SESSION_ID);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION_ID);
  });

  beforeEach(() => {
    db.prepare('DELETE FROM session_shares WHERE app_session_id = ?').run(APP_SESSION_ID);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION_ID);
    seedAppSession();
  });

  it('service.createOrRenew issues a 32-hex-char token that middleware accepts (200 + shareContext)', async () => {
    const ctx = sessionSharesService.createOrRenew(APP_SESSION_ID, USER_ID);

    // 1. Token shape must match middleware regex: 32 hex chars, 128-bit entropy.
    expect(ctx.token).toHaveLength(32);
    expect(/^[0-9a-f]{32}$/.test(ctx.token)).toBe(true);

    // 2. The exact same token MUST pass through the middleware (no 410).
    const res = await request(makeApp()).get(`/x/${ctx.token}`);

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.ctx).toMatchObject({
      token: ctx.token,
      appSessionId: APP_SESSION_ID,
      sharedBy: USER_ID,
      expiresAt: ctx.expiresAt,
    });
  });

  it('service.rotate also issues a 32-hex-char token that middleware accepts', async () => {
    // Seed initial row via createOrRenew first, then rotate.
    sessionSharesService.createOrRenew(APP_SESSION_ID, USER_ID);
    const ctx = sessionSharesService.rotate(APP_SESSION_ID, USER_ID);

    expect(ctx.token).toHaveLength(32);
    expect(/^[0-9a-f]{32}$/.test(ctx.token)).toBe(true);

    const res = await request(makeApp()).get(`/x/${ctx.token}`);
    expect(res.status).toBe(200);
    expect(res.body.ctx.token).toBe(ctx.token);
  });
});
