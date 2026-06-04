/**
 * Regression: Unified Task Layer S2 — task extraction tick (Phase 3 / Task 3.3).
 *
 * runTaskExtractionTick orchestrates:
 *   1. Flag check (extractor.enabled) — if false, no work.
 *   2. Candidate selection — sessions updated within lookback_days AND without
 *      any TodoWrite frame.
 *   3. Per-session throttle — skip if last_run_at within 30 minutes.
 *   4. Call extractTasksFromSession + persist via sessionTasksDb.insertExtracted.
 *   5. Record run timestamp.
 *
 * Tests use the real SQLite DB (test server's DB) plus a mocked Anthropic
 * client and a mocked loadMessageTail, so no network and no disk JSONL reads.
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
const { runTaskExtractionTick, selectCandidateSessions } =
  await import('@server/jobs/task-extraction');
const { knowledgeDb } = await import('@server/database/knowledge');

const PROJECT = '/tmp/test-s2-tick';

function setConfig(key: string, value: number): void {
  knowledgeDb.setConfig(key, value, 'human');
}

function clearDb(): void {
  db.prepare('DELETE FROM session_tasks WHERE project_path = ?').run(PROJECT);
  db.prepare('DELETE FROM task_extraction_runs WHERE project_path = ?').run(PROJECT);
  db.prepare('DELETE FROM app_sessions WHERE project_path = ?').run(PROJECT);
}

function seedSession(id: string, updatedAtMs: number): void {
  // app_sessions.updated_at is DATETIME — store via SQLite datetime() of epoch ms.
  const iso = new Date(updatedAtMs).toISOString();
  db.prepare(
    `INSERT INTO app_sessions (app_session_id, project_path, provider, updated_at)
     VALUES (?, ?, 'claude', ?)`
  ).run(id, PROJECT, iso);
}

function seedTodoWrite(session_id: string): void {
  sessionTasksDb.upsertFrame({
    session_id,
    project_path: PROJECT,
    frame_id: 'frame-x',
    items: [{ ordinal: 0, content: 'existing todo', status: 'pending' }],
  });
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
      typeof runTaskExtractionTick
    >[0]['anthropic'],
    create,
  };
}

const FAKE_TAIL = [
  { role: 'user' as const, content: '帮我加一下日志' },
  { role: 'assistant' as const, content: '好的，日志加好了' },
];

beforeEach(() => {
  clearDb();
  // Reset config to defaults
  setConfig('extractor.enabled', 0);
  setConfig('extractor.lookback_days', 14);
  setConfig('extractor.max_sessions_per_tick', 20);
  // invalidate cache so tests see new config
  // (knowledge-config caches for 30s; force re-read)
});

afterEach(() => {
  clearDb();
});

describe('runTaskExtractionTick — disabled flag short-circuits', () => {
  it('returns processed=0 and never invokes Anthropic when extractor.enabled=0', async () => {
    setConfig('extractor.enabled', 0);
    const now = Date.now();
    seedSession('s-disabled-1', now - 1 * 86400000);
    const { client, create } = mockAnthropic('{"tasks":[]}');
    const result = await runTaskExtractionTick({
      now,
      anthropic: client,
      loadMessageTail: async () => FAKE_TAIL,
      project_path: PROJECT,
    });
    expect(result.skipped).toBe('disabled');
    expect(result.processed).toBe(0);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('selectCandidateSessions — lookback filtering', () => {
  it('respects lookback_days=7: includes 5-day-old session, excludes 14-day-old', () => {
    const now = Date.now();
    seedSession('s-recent', now - 5 * 86400000);
    seedSession('s-old', now - 14 * 86400000);
    const ids = selectCandidateSessions({
      now,
      lookback_days: 7,
      max_count: 100,
      project_path: PROJECT,
    }).map((c) => c.session_id);
    expect(ids).toContain('s-recent');
    expect(ids).not.toContain('s-old');
  });

  it('excludes sessions that already have TodoWrite frames', () => {
    const now = Date.now();
    seedSession('s-with-todo', now - 1 * 86400000);
    seedSession('s-without-todo', now - 1 * 86400000);
    seedTodoWrite('s-with-todo');
    const ids = selectCandidateSessions({
      now,
      lookback_days: 30,
      max_count: 100,
      project_path: PROJECT,
    }).map((c) => c.session_id);
    expect(ids).toContain('s-without-todo');
    expect(ids).not.toContain('s-with-todo');
  });

  it('caps result at max_count', () => {
    const now = Date.now();
    for (let i = 0; i < 5; i++) {
      seedSession(`s-cap-${i}`, now - 1 * 86400000);
    }
    const ids = selectCandidateSessions({
      now,
      lookback_days: 30,
      max_count: 2,
      project_path: PROJECT,
    });
    expect(ids).toHaveLength(2);
  });
});

describe('runTaskExtractionTick — per-session throttle', () => {
  it('skips session whose last_run_at is < 30 minutes ago', async () => {
    setConfig('extractor.enabled', 1);
    const now = Date.now();
    seedSession('s-throttled', now - 1 * 86400000);
    // Mark as just-ran (5 minutes ago)
    taskExtractionRunsDb.recordRun('s-throttled', PROJECT, now - 5 * 60_000);
    const { client, create } = mockAnthropic(
      JSON.stringify({
        tasks: [
          {
            content: 'Should not be extracted',
            active_form: 'should',
            status: 'pending',
            ordinal: 0,
            confidence: 0.95,
          },
        ],
      })
    );
    const result = await runTaskExtractionTick({
      now,
      anthropic: client,
      loadMessageTail: async () => FAKE_TAIL,
      project_path: PROJECT,
    });
    expect(create).not.toHaveBeenCalled();
    expect(result.processed).toBe(0);
    expect(result.throttled).toBe(1);
  });

  it('processes session whose last_run_at is > 30 minutes ago', async () => {
    setConfig('extractor.enabled', 1);
    const now = Date.now();
    seedSession('s-fresh', now - 1 * 86400000);
    taskExtractionRunsDb.recordRun('s-fresh', PROJECT, now - 61 * 60_000); // 61 min ago
    const { client, create } = mockAnthropic(
      JSON.stringify({
        tasks: [
          {
            content: 'New task',
            active_form: 'Doing new',
            status: 'pending',
            ordinal: 0,
            confidence: 0.9,
          },
        ],
      })
    );
    const result = await runTaskExtractionTick({
      now,
      anthropic: client,
      loadMessageTail: async () => FAKE_TAIL,
      project_path: PROJECT,
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(result.processed).toBe(1);
    expect(result.extracted).toBe(1);

    // Verify row landed in session_tasks
    const rows = sessionTasksDb.listBySession('s-fresh');
    expect(rows).toHaveLength(1);
    expect(rows[0].source).toBe('archaeology');
    expect(rows[0].content).toBe('New task');

    // Verify last_run_at updated
    const lastRun = taskExtractionRunsDb.getLastRun('s-fresh');
    expect(lastRun).not.toBeNull();
    expect(lastRun!).toBeGreaterThanOrEqual(now - 1000);
  });
});

describe('runTaskExtractionTick — happy path', () => {
  it('extracts and persists for an enabled, in-window, never-run, no-todowrite session', async () => {
    setConfig('extractor.enabled', 1);
    const now = Date.now();
    seedSession('s-happy', now - 2 * 86400000);
    const { client, create } = mockAnthropic(
      JSON.stringify({
        tasks: [
          {
            content: 'Task one',
            active_form: 'Doing one',
            status: 'completed',
            ordinal: 0,
            confidence: 0.95,
          },
          {
            content: 'Task two',
            active_form: 'Doing two',
            status: 'pending',
            ordinal: 1,
            confidence: 0.8,
          },
        ],
      })
    );
    const result = await runTaskExtractionTick({
      now,
      anthropic: client,
      loadMessageTail: async () => FAKE_TAIL,
      project_path: PROJECT,
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(result.processed).toBe(1);
    expect(result.extracted).toBe(2);
    const rows = sessionTasksDb.listBySession('s-happy');
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.content).sort()).toEqual(['Task one', 'Task two']);
    expect(rows.every((r) => r.source === 'archaeology')).toBe(true);
  });

  it('is idempotent — re-running with same LLM output does not duplicate rows', async () => {
    setConfig('extractor.enabled', 1);
    const now = Date.now();
    seedSession('s-idem', now - 2 * 86400000);
    const cannedResp = JSON.stringify({
      tasks: [
        {
          content: 'Repeat task',
          active_form: 'Repeating',
          status: 'pending',
          ordinal: 0,
          confidence: 0.95,
        },
      ],
    });
    const { client: c1 } = mockAnthropic(cannedResp);
    await runTaskExtractionTick({
      now,
      anthropic: c1,
      loadMessageTail: async () => FAKE_TAIL,
      project_path: PROJECT,
    });
    expect(sessionTasksDb.listBySession('s-idem')).toHaveLength(1);

    // Clear throttle so we re-process
    db.prepare('DELETE FROM task_extraction_runs WHERE session_id = ?').run('s-idem');

    const { client: c2 } = mockAnthropic(cannedResp);
    const result = await runTaskExtractionTick({
      now: now + 70 * 60_000,
      anthropic: c2,
      loadMessageTail: async () => FAKE_TAIL,
      project_path: PROJECT,
    });
    expect(result.extracted).toBe(0); // INSERT OR IGNORE skipped the dupe
    expect(sessionTasksDb.listBySession('s-idem')).toHaveLength(1);
  });
});
