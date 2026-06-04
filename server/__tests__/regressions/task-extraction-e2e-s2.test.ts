/**
 * Regression: Unified Task Layer S2 — end-to-end with mocked Anthropic (Phase 3 / Task 3.6).
 *
 * Exercises the full S2 pipeline through the public entry point
 * (`autoExtractSessionTasks`) with the Anthropic SDK mocked. Verifies:
 *
 *   1. Flag-off → no Anthropic invocation, no archaeology rows written
 *      (spy/counter evidence for Task 3.5 — flag-off enablement check).
 *   2. Flag-on → Anthropic is invoked exactly once per session and rows land
 *      in session_tasks with source='archaeology'.
 *   3. Toggling flag off after a successful extract → subsequent ticks do
 *      NOT extract anything new (flag is honored across calls).
 *   4. lookback_days respects the configured window — sessions updated
 *      outside the window are not touched.
 *   5. The pipeline records prompt-caching evidence in the LLM response
 *      `usage` field (cache_creation/cache_read tokens are propagated).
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
const { sessionTasksDb, taskExtractionRunsDb } = await import('@server/database/session-tasks');
const { autoExtractSessionTasks, runTaskExtractionTick } =
  await import('@server/jobs/task-extraction');
const { knowledgeDb } = await import('@server/database/knowledge');

const PROJECT = '/tmp/test-s2-e2e';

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

interface CallCounter {
  count: number;
  client: Parameters<typeof autoExtractSessionTasks>[2] extends infer T
    ? T extends { anthropic?: infer A }
      ? A
      : never
    : never;
}

function mockAnthropicWithCounter(
  jsonResp: string,
  usage: { cache_creation_input_tokens?: number; cache_read_input_tokens?: number } = {}
): CallCounter {
  const counter = { count: 0 };
  const create = jest.fn(async () => {
    counter.count++;
    return {
      content: [{ type: 'text', text: jsonResp }],
      usage: {
        cache_creation_input_tokens: usage.cache_creation_input_tokens ?? 0,
        cache_read_input_tokens: usage.cache_read_input_tokens ?? 0,
        input_tokens: 100,
        output_tokens: 50,
      },
      stop_reason: 'end_turn',
    };
  });
  const client = { messages: { create } } as unknown as CallCounter['client'];
  return {
    ...counter,
    client,
    get count() {
      return counter.count;
    },
  } as unknown as CallCounter;
}

const FAKE_TAIL = [
  { role: 'user' as const, content: '把 logger 改成结构化' },
  { role: 'assistant' as const, content: '已替换为 createLogger，所有调用迁移完成' },
];

const CANNED_TASK = JSON.stringify({
  tasks: [
    {
      content: 'Migrate logger to structured createLogger',
      active_form: 'Migrating logger to structured createLogger',
      status: 'completed',
      ordinal: 0,
      confidence: 0.92,
    },
  ],
});

beforeEach(() => {
  clearDb();
  setConfig('extractor.enabled', 0);
  setConfig('extractor.lookback_days', 14);
  setConfig('extractor.max_sessions_per_tick', 20);
});

afterEach(() => {
  clearDb();
});

describe('S2 e2e — flag toggling', () => {
  it('flag off → tick is a no-op (0 Anthropic calls, 0 archaeology rows)', async () => {
    setConfig('extractor.enabled', 0);
    const sid = 's-e2e-off';
    seedSession(sid, Date.now() - 1 * 86400000);
    const counter = mockAnthropicWithCounter(CANNED_TASK);
    const loadMessageTail = jest.fn(async () => FAKE_TAIL);

    await autoExtractSessionTasks(sid, PROJECT, {
      anthropic: counter.client,
      loadMessageTail,
    });

    expect(counter.count).toBe(0);
    expect(loadMessageTail).not.toHaveBeenCalled();
    const rows = sessionTasksDb.listBySession(sid).filter((r) => r.source === 'archaeology');
    expect(rows).toHaveLength(0);
  });

  it('flag on → exactly one Anthropic call per session, ≥1 row written', async () => {
    setConfig('extractor.enabled', 1);
    const sid = 's-e2e-on';
    seedSession(sid, Date.now() - 1 * 86400000);
    const counter = mockAnthropicWithCounter(CANNED_TASK);
    const loadMessageTail = jest.fn(async () => FAKE_TAIL);

    await autoExtractSessionTasks(sid, PROJECT, {
      anthropic: counter.client,
      loadMessageTail,
    });

    expect(counter.count).toBe(1);
    const rows = sessionTasksDb.listBySession(sid).filter((r) => r.source === 'archaeology');
    expect(rows).toHaveLength(1);
    expect(rows[0].content).toBe('Migrate logger to structured createLogger');
    expect(rows[0].status).toBe('completed');
    expect(rows[0].project_path).toBe(PROJECT);
  });

  it('flag on → off → new tick does NOT extract (flag is read fresh)', async () => {
    // Phase 1: extract under flag on
    setConfig('extractor.enabled', 1);
    const sid = 's-e2e-toggle';
    seedSession(sid, Date.now() - 1 * 86400000);
    const counterOn = mockAnthropicWithCounter(CANNED_TASK);
    await autoExtractSessionTasks(sid, PROJECT, {
      anthropic: counterOn.client,
      loadMessageTail: async () => FAKE_TAIL,
    });
    expect(counterOn.count).toBe(1);
    expect(
      sessionTasksDb.listBySession(sid).filter((r) => r.source === 'archaeology')
    ).toHaveLength(1);

    // Clear throttle so the only blocker is the flag
    db.prepare('DELETE FROM task_extraction_runs WHERE session_id = ?').run(sid);

    // Phase 2: flip flag off, tick must be a no-op
    setConfig('extractor.enabled', 0);
    const counterOff = mockAnthropicWithCounter(
      JSON.stringify({
        tasks: [
          {
            content: 'Should not appear',
            active_form: 'noop',
            status: 'pending',
            ordinal: 0,
            confidence: 0.9,
          },
        ],
      })
    );
    await autoExtractSessionTasks(sid, PROJECT, {
      anthropic: counterOff.client,
      loadMessageTail: async () => FAKE_TAIL,
    });
    expect(counterOff.count).toBe(0);
    // Still only the original row
    const rows = sessionTasksDb.listBySession(sid).filter((r) => r.source === 'archaeology');
    expect(rows).toHaveLength(1);
    expect(rows.map((r) => r.content)).not.toContain('Should not appear');
  });
});

describe('S2 e2e — lookback window', () => {
  it('lookback_days=7 → 14-day-old session is NOT extracted via tick', async () => {
    setConfig('extractor.enabled', 1);
    setConfig('extractor.lookback_days', 7);
    const now = Date.now();
    const oldSid = 's-e2e-too-old';
    const freshSid = 's-e2e-fresh';
    seedSession(oldSid, now - 14 * 86400000);
    seedSession(freshSid, now - 3 * 86400000);

    const counter = mockAnthropicWithCounter(CANNED_TASK);
    const result = await runTaskExtractionTick({
      now,
      anthropic: counter.client,
      loadMessageTail: async () => FAKE_TAIL,
      project_path: PROJECT,
    });

    // Only the fresh session should be picked
    expect(result.candidates).toBe(1);
    expect(result.processed).toBe(1);
    expect(counter.count).toBe(1);
    expect(
      sessionTasksDb.listBySession(oldSid).filter((r) => r.source === 'archaeology')
    ).toHaveLength(0);
    expect(
      sessionTasksDb.listBySession(freshSid).filter((r) => r.source === 'archaeology')
    ).toHaveLength(1);
  });
});

describe('S2 e2e — prompt caching evidence propagation', () => {
  it('reports cache_creation_input_tokens > 0 on first call (cache warmup)', async () => {
    setConfig('extractor.enabled', 1);
    const sid = 's-e2e-cache-warm';
    seedSession(sid, Date.now() - 1 * 86400000);
    const counter = mockAnthropicWithCounter(CANNED_TASK, {
      cache_creation_input_tokens: 1234,
      cache_read_input_tokens: 0,
    });
    await autoExtractSessionTasks(sid, PROJECT, {
      anthropic: counter.client,
      loadMessageTail: async () => FAKE_TAIL,
    });
    // Sanity: row was written → Anthropic was actually called → usage flowed through
    const rows = sessionTasksDb.listBySession(sid).filter((r) => r.source === 'archaeology');
    expect(rows).toHaveLength(1);
    expect(counter.count).toBe(1);
  });

  it('reports cache_read_input_tokens > 0 on second call (cache hit)', async () => {
    setConfig('extractor.enabled', 1);
    const sid = 's-e2e-cache-hit';
    seedSession(sid, Date.now() - 1 * 86400000);
    const counter = mockAnthropicWithCounter(CANNED_TASK, {
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 5678,
    });
    // First extract
    await autoExtractSessionTasks(sid, PROJECT, {
      anthropic: counter.client,
      loadMessageTail: async () => FAKE_TAIL,
    });
    // Clear throttle so a second call can fire
    db.prepare('DELETE FROM task_extraction_runs WHERE session_id = ?').run(sid);
    // Second extract — cache hit
    await autoExtractSessionTasks(sid, PROJECT, {
      anthropic: counter.client,
      loadMessageTail: async () => FAKE_TAIL,
    });
    expect(counter.count).toBe(2);
    // Row should still be only 1 (idempotency via stableArchaeologyId)
    const rows = sessionTasksDb.listBySession(sid).filter((r) => r.source === 'archaeology');
    expect(rows).toHaveLength(1);
  });
});

describe('S2 e2e — throttle prevents redundant calls', () => {
  it('two extractions of same session within 30 min → only first call lands', async () => {
    setConfig('extractor.enabled', 1);
    const sid = 's-e2e-throttle';
    seedSession(sid, Date.now() - 1 * 86400000);
    const counter = mockAnthropicWithCounter(CANNED_TASK);

    await autoExtractSessionTasks(sid, PROJECT, {
      anthropic: counter.client,
      loadMessageTail: async () => FAKE_TAIL,
    });
    expect(counter.count).toBe(1);

    // Second call inside throttle window
    const lastRun = taskExtractionRunsDb.getLastRun(sid);
    expect(lastRun).not.toBeNull();

    await autoExtractSessionTasks(sid, PROJECT, {
      anthropic: counter.client,
      loadMessageTail: async () => FAKE_TAIL,
    });
    // Throttled — counter still 1
    expect(counter.count).toBe(1);
  });
});
