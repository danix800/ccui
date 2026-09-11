import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { beforeAll, beforeEach, describe, it, expect } from '@jest/globals';
import express from 'express';
import request from 'supertest';

/**
 * Regression: session-share Heal-1 (H-1a / H-1b) —
 * Public share endpoint `GET /api/public/share/:token/session` MUST return
 * the full messages array so the anonymous viewer can render the transcript
 * via <PresentationOverlay>.
 *
 * Spec: docs/specs/session-share.md §2.1#2 (anonymous viewer reads full
 * messages) and §5 (API contract mentions `messages` field).
 *
 * Prior P3 build only returned `session_metadata`, forcing the public page
 * to render a metadata-only "receipt" view. This test locks the messages
 * field into the contract.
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
const publicShareRouter = (await import('@server/routes/public-share')).default;

const APP_SESSION_ID = 'test-session-share-public-msgs';
const PROVIDER_SESSION_ID = 'provider-heal1-msgs';
const PROJECT_PATH = '/tmp/heal1-public-msgs';

function seedAppSession(): void {
  const now = Date.now();
  db.prepare(
    `INSERT OR REPLACE INTO app_sessions
       (app_session_id, project_path, provider, provider_session_id, title,
        message_count, created_at, updated_at, last_activity)
     VALUES (?, ?, 'claude', ?, ?, ?, ?, ?, ?)`
  ).run(
    APP_SESSION_ID,
    PROJECT_PATH,
    PROVIDER_SESSION_ID,
    'heal1 messages test',
    2,
    new Date(now).toISOString(),
    new Date(now).toISOString(),
    new Date(now).toISOString()
  );
}

function seedMessages(): void {
  // Seed 2 messages into the message_index so the fallback path (used when
  // provider JSONL is absent) can surface them for the public route.
  const rows: Array<[string, string, string]> = [
    ['msg-heal1-u', 'user', 'Hello Heal-1'],
    ['msg-heal1-a', 'assistant', 'Assistant reply for Heal-1'],
  ];
  for (const [id, role, content] of rows) {
    db.prepare(
      `INSERT OR REPLACE INTO message_index
         (session_id, project_path, message_id, role, content, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(PROVIDER_SESSION_ID, PROJECT_PATH, id, role, content, new Date().toISOString());
  }
}

function makeApp(): express.Express {
  const app = express();
  app.use('/api/public/share', publicShareRouter);
  return app;
}

describe('GET /api/public/share/:token/session returns messages (Heal-1 H-1a)', () => {
  beforeAll(() => {
    db.prepare('DELETE FROM session_shares WHERE app_session_id = ?').run(APP_SESSION_ID);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION_ID);
    db.prepare('DELETE FROM message_index WHERE session_id = ?').run(PROVIDER_SESSION_ID);
  });

  beforeEach(() => {
    db.prepare('DELETE FROM session_shares WHERE app_session_id = ?').run(APP_SESSION_ID);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(APP_SESSION_ID);
    db.prepare('DELETE FROM message_index WHERE session_id = ?').run(PROVIDER_SESSION_ID);
    seedAppSession();
    seedMessages();
  });

  it('response body includes messages array with the seeded transcript', async () => {
    const now = Date.now();
    const token = 'b'.repeat(32);
    sessionSharesDb.upsert({
      app_session_id: APP_SESSION_ID,
      share_token: token,
      created_by: 'alice',
      created_at: now,
      expires_at: now + 86_400_000,
    });

    const res = await request(makeApp()).get(`/api/public/share/${token}/session`);

    expect(res.status).toBe(200);
    // Contract guarantee: `messages` is present as an array.
    expect(Array.isArray(res.body.messages)).toBe(true);
    // And it must actually surface the seeded transcript, not an empty stub.
    expect(res.body.messages.length).toBeGreaterThanOrEqual(1);
    // Spot-check role granularity so a viewer can distinguish user/assistant turns.
    const roles = res.body.messages
      .map((m: { role?: string; message?: { role?: string } }) => m.role ?? m.message?.role)
      .filter(Boolean);
    expect(roles).toEqual(expect.arrayContaining(['user', 'assistant']));
  });
});
