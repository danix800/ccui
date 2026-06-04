import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { jest, beforeEach, afterEach, describe, it, expect } from '@jest/globals';

import type { SendMessageInput, SendMessageResult } from '@server/services/session-orchestrator';

/**
 * Regression: PGE notify-deadlock Plan C — server-driven Planner notification
 * on `report_gen`.
 *
 * Plans A (clear stale Pushable on persistent reap) and B (Pushable.isDone()
 * + orchestrator stale-input gate) fix the SDK-side root cause of the PGE
 * notify deadlock. Plan C is the defensive outer layer: the harness HTTP
 * route handler for `POST /harness/reports` (type=completion) must, AFTER
 * persisting the `completion_submitted` event, proactively notify the
 * Planner via `getSessionOrchestrator().sendMessage`. This advances the PGE
 * pipeline even if the Generator's own client-side `send_msg` is dropped by
 * SDK idle reap.
 *
 * The notification is exposed as `notifyPlannerOfCompletion` (modeled after
 * `notifyPlannerOfUnblockedItems`) so this regression test can drive it
 * in-process — mirroring `harness-dependency-notify.test.ts`. The test
 * server's running session-orchestrator is not affected by our mock; we
 * instead override `DATABASE_PATH` to point at the test-server's SQLite,
 * mock the orchestrator module BEFORE the dynamic harness route import, and
 * invoke `notifyPlannerOfCompletion` directly.
 */

// ── DB path must be set BEFORE the harness module imports its connection ──
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

const mockSendMessage = jest.fn<
  (rawSessionId: string, input: SendMessageInput) => Promise<SendMessageResult>
>(async () => ({
  success: true as const,
  sessionId: 'app-planner',
  message: 'Message sent',
}));

jest.unstable_mockModule('@server/services/session-orchestrator', () => ({
  getSessionOrchestrator: () => ({
    sendMessage: mockSendMessage,
    createSession: jest.fn(),
    getPendingRequest: jest.fn(),
    setBroadcaster: jest.fn(),
  }),
}));

const { harnessDb } = await import('@server/harness/database/harness-db');
const { notifyPlannerOfCompletion } = await import('@server/harness/routes/harness');
const { db } = await import('@server/database/connection');

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

interface Fixture {
  suffix: string;
  flId: string;
  plannerSessionId: string;
  plannerProjectPath: string;
  generatorSessionId: string;
}

function seedFixture(): Fixture {
  const suffix = uniqueSuffix();
  const plannerSessionId = `plan-c-planner-${suffix}`;
  const plannerProjectPath = `/tmp/plan-c-planner-${suffix}`;
  const generatorSessionId = `plan-c-generator-${suffix}`;

  db.prepare('INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)').run(
    plannerSessionId,
    plannerProjectPath
  );

  const flId = `fl-plan-c-${suffix}`;
  harnessDb.createFeatureList({
    id: flId,
    sessionId: plannerSessionId,
    name: `Plan C Regression ${suffix}`,
    features: [{ name: 'item-1' }],
  });

  return { suffix, flId, plannerSessionId, plannerProjectPath, generatorSessionId };
}

function teardown(fx: Fixture): void {
  db.prepare('DELETE FROM harness_events WHERE feature_list_id = ?').run(fx.flId);
  db.prepare('DELETE FROM harness_reports WHERE feature_list_id = ?').run(fx.flId);
  db.prepare('DELETE FROM feature_items WHERE feature_list_id = ?').run(fx.flId);
  db.prepare('DELETE FROM feature_lists WHERE id = ?').run(fx.flId);
  db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(fx.plannerSessionId);
}

describe('Regression: PGE Plan C — server-side Planner notify on report_gen', () => {
  let fx: Fixture | undefined;

  beforeEach(() => {
    mockSendMessage.mockClear();
    mockSendMessage.mockImplementation(async () => ({
      success: true as const,
      sessionId: 'app-planner',
      message: 'Message sent',
    }));
  });

  afterEach(() => {
    if (fx) {
      teardown(fx);
      fx = undefined;
    }
  });

  it('invokes getSessionOrchestrator().sendMessage with Planner sid and a Generator completion message', async () => {
    fx = seedFixture();

    await notifyPlannerOfCompletion({
      featureListId: fx.flId,
      generatorSessionId: fx.generatorSessionId,
      reportSummary: 'unit-test summary line',
      eventId: 4242,
    });

    expect(mockSendMessage).toHaveBeenCalledTimes(1);
    const [sid, input] = mockSendMessage.mock.calls[0] as [
      string,
      { projectPath: string; message: string },
    ];
    expect(sid).toBe(fx.plannerSessionId);
    expect(input.projectPath).toBe(fx.plannerProjectPath);
    // Message must reference both the generator and the feature_list so the
    // Planner can resume the PGE flow.
    expect(input.message).toMatch(/Generator|report_gen|completion/);
    expect(input.message).toContain(fx.flId);
    // Task 5: the message body MUST embed the `completion_submitted` event id
    // so the Planner can dedupe between this server-side notify and the
    // Generator's own client-side `send_msg`. The event_id line is appended
    // LAST so a simple tail-line parse on the Planner side is reliable.
    expect(input.message).toMatch(/event_id=\d+/);
    expect(input.message).toMatch(/\(event_id=4242\)$/);
  });

  it('does not throw and does not call sendMessage when the feature_list is missing', async () => {
    await expect(
      notifyPlannerOfCompletion({
        featureListId: 'fl-plan-c-missing-xxx',
        generatorSessionId: 'plan-c-gen-xxx',
      })
    ).resolves.toBeUndefined();
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it('does not throw and does not call sendMessage when the Planner app_session has no project_path', async () => {
    // Seed an FL whose session_id points at a non-existent app_session row.
    const suffix = uniqueSuffix();
    const flId = `fl-plan-c-orphan-${suffix}`;
    const orphanSid = `plan-c-orphan-planner-${suffix}`;
    harnessDb.createFeatureList({
      id: flId,
      sessionId: orphanSid,
      name: `Plan C Orphan ${suffix}`,
      features: [{ name: 'item-1' }],
    });

    try {
      await expect(
        notifyPlannerOfCompletion({
          featureListId: flId,
          generatorSessionId: `plan-c-gen-${suffix}`,
        })
      ).resolves.toBeUndefined();
      expect(mockSendMessage).not.toHaveBeenCalled();
    } finally {
      db.prepare('DELETE FROM feature_items WHERE feature_list_id = ?').run(flId);
      db.prepare('DELETE FROM feature_lists WHERE id = ?').run(flId);
    }
  });

  it('swallows sendMessage errors so the report submission is never rolled back', async () => {
    fx = seedFixture();
    mockSendMessage.mockRejectedValueOnce(new Error('orchestrator down'));

    await expect(
      notifyPlannerOfCompletion({
        featureListId: fx.flId,
        generatorSessionId: fx.generatorSessionId,
      })
    ).resolves.toBeUndefined();
    expect(mockSendMessage).toHaveBeenCalledTimes(1);
  });
});
