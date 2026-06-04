/**
 * Regression: Unified Task Layer S2 — opt-in archaeology task-pass (Phase 3 / Task 3.4).
 *
 * `autoExtractSessionTasks(sessionId, projectPath, deps?)` is the per-session
 * hook the message loop fires after `autoExtractSessionKnowledge`. It must:
 *   1. Read `extractor.enabled`. If false → return immediately, no Anthropic
 *      call, no DB writes.
 *   2. When enabled, invoke `runTaskExtractionTick` scoped to projectPath so
 *      adjacent projects' sessions aren't dragged in.
 *   3. Never throw — fire-and-forget.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { jest, describe, it, expect, beforeEach, afterEach } from '@jest/globals';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

const { db } = await import('@server/database/connection');
const { sessionTasksDb } = await import('@server/database/session-tasks');
const { autoExtractSessionTasks } = await import('@server/jobs/task-extraction');
const { knowledgeDb } = await import('@server/database/knowledge');

const PROJECT = '/tmp/test-s2-optin';

function setConfig(key: string, value: number): void {
  knowledgeDb.setConfig(key, value, 'human');
}

function clearDb(): void {
  db.prepare('DELETE FROM session_tasks WHERE project_path = ?').run(PROJECT);
  db.prepare('DELETE FROM task_extraction_runs WHERE project_path = ?').run(PROJECT);
  db.prepare('DELETE FROM app_sessions WHERE project_path = ?').run(PROJECT);
}

function seedSession(id: string, updatedAtMs: number): void {
  const iso = new Date(updatedAtMs).toISOString();
  db.prepare(
    `INSERT INTO app_sessions (app_session_id, project_path, provider, updated_at)
     VALUES (?, ?, 'claude', ?)`
  ).run(id, PROJECT, iso);
}

function mockAnthropic(jsonResp: string) {
  const create = jest.fn(async () => ({
    content: [{ type: 'text', text: jsonResp }],
    usage: {
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      input_tokens: 100,
      output_tokens: 50,
    },
    stop_reason: 'end_turn',
  }));
  return {
    client: { messages: { create } } as unknown as Parameters<
      typeof autoExtractSessionTasks
    >[2] extends infer T
      ? T extends { anthropic?: infer A }
        ? A
        : never
      : never,
    create,
  };
}

const FAKE_TAIL = [
  { role: 'user' as const, content: '帮我把 utils 改成 ESM' },
  { role: 'assistant' as const, content: '改完了' },
];

beforeEach(() => {
  clearDb();
  setConfig('extractor.enabled', 0);
  setConfig('extractor.lookback_days', 14);
  setConfig('extractor.max_sessions_per_tick', 20);
});

afterEach(() => {
  clearDb();
});

describe('autoExtractSessionTasks — flag gate', () => {
  it('returns immediately when extractor.enabled=0 (no Anthropic call, no rows)', async () => {
    setConfig('extractor.enabled', 0);
    const sessionId = 's-optin-off';
    seedSession(sessionId, Date.now() - 1 * 86400000);
    const { client, create } = mockAnthropic('{"tasks":[]}');
    const loadMessageTail = jest.fn(async () => FAKE_TAIL);

    await autoExtractSessionTasks(sessionId, PROJECT, {
      anthropic: client,
      loadMessageTail,
    });

    expect(create).not.toHaveBeenCalled();
    expect(loadMessageTail).not.toHaveBeenCalled();
    const rows = sessionTasksDb.listBySession(sessionId);
    expect(rows.filter((r) => r.source === 'archaeology')).toHaveLength(0);
  });
});

describe('autoExtractSessionTasks — flag on', () => {
  it('extracts and persists ≥1 archaeology row when extractor.enabled=1', async () => {
    setConfig('extractor.enabled', 1);
    const sessionId = 's-optin-on';
    seedSession(sessionId, Date.now() - 1 * 86400000);
    const { client, create } = mockAnthropic(
      JSON.stringify({
        tasks: [
          {
            content: 'Convert utils to ESM',
            active_form: 'Converting utils to ESM',
            status: 'completed',
            ordinal: 0,
            confidence: 0.9,
          },
        ],
      })
    );
    const loadMessageTail = jest.fn(async () => FAKE_TAIL);

    await autoExtractSessionTasks(sessionId, PROJECT, {
      anthropic: client,
      loadMessageTail,
    });

    expect(create).toHaveBeenCalledTimes(1);
    const rows = sessionTasksDb.listBySession(sessionId).filter((r) => r.source === 'archaeology');
    expect(rows).toHaveLength(1);
    expect(rows[0].content).toBe('Convert utils to ESM');
    expect(rows[0].status).toBe('completed');
  });

  it('never throws when Anthropic call rejects (fire-and-forget contract)', async () => {
    setConfig('extractor.enabled', 1);
    const sessionId = 's-optin-throws';
    seedSession(sessionId, Date.now() - 1 * 86400000);
    const create = jest.fn(async () => {
      throw new Error('boom');
    });
    const client = { messages: { create } } as unknown as Parameters<
      typeof autoExtractSessionTasks
    >[2] extends infer T
      ? T extends { anthropic?: infer A }
        ? A
        : never
      : never;
    const loadMessageTail = jest.fn(async () => FAKE_TAIL);

    await expect(
      autoExtractSessionTasks(sessionId, PROJECT, {
        anthropic: client,
        loadMessageTail,
      })
    ).resolves.toBeUndefined();
  });
});
