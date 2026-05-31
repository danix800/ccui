import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { jest, describe, it, expect, beforeEach, afterEach } from '@jest/globals';

import type {
  CreateSessionInput,
  CreateSessionResult,
} from '@server/services/session-orchestrator';

/**
 * Regression: PGE Sprint 4 F-D3 — `dispatchAutoGenerator` must propagate the
 * Planner session id as both `parentSessionId` and inside `linkedSessionIds`
 * on the orchestrator service input so the spawned Generator can `send_msg`
 * back to its Planner and the UI nests the spawn under the parent session.
 * Sprint 3 F-I8-2 shipped without either field; F-D2 enriched the envelope
 * text but left the propagation bare. F-D3 closes the loop.
 *
 * Sprint 5 P2.7: the harness now invokes the session-orchestrator service
 * in-process; the HTTP body field `parentAppSessionId` is mapped to the
 * service input field `parentSessionId` by `dispatchAutoGenerator`.
 */

// ── DB path must be set BEFORE the harness module imports its connection ──
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

const mockCreateSession = jest.fn<(input: CreateSessionInput) => Promise<CreateSessionResult>>(
  async () => ({
    success: true as const,
    requestId: 'req-test',
    sessionId: null as string | null,
    appSessionId: 'app-auto-spawn-d3',
    projectPath: '/tmp/proj',
    provider: 'claude' as const,
    message: 'Session creation started.',
    status: 'starting' as const,
  })
);
jest.unstable_mockModule('@server/services/session-orchestrator', () => ({
  getSessionOrchestrator: () => ({
    createSession: mockCreateSession,
    sendMessage: jest.fn(),
    getPendingRequest: jest.fn(),
    setBroadcaster: jest.fn(),
  }),
}));

const { harnessDb } = await import('@server/harness/database/harness-db');
const { db } = await import('@server/database/connection');
const { dispatchAutoGenerator } = await import('@server/harness/routes/harness');

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe('Regression: PGE Sprint 4 F-D3 dispatchAutoGenerator parent/linked propagation', () => {
  let flId: string;
  let itemId: string;
  let plannerSessionId: string;

  beforeEach(() => {
    mockCreateSession.mockClear();
    const suffix = uniqueSuffix();
    plannerSessionId = `f-d3-planner-${suffix}`;
    flId = `fl-f-d3p-${suffix}`;
    itemId = `${flId}-1`;

    db.prepare(
      'INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)'
    ).run(plannerSessionId, `/tmp/f-d3-${suffix}`);

    harnessDb.createFeatureList({
      id: flId,
      sessionId: plannerSessionId,
      name: `F-D3 parent test ${suffix}`,
      projectPath: `/tmp/f-d3-${suffix}`,
      features: [
        {
          name: 'parent test',
          brief: 'parent/linked propagation feature.',
          scopeFiles: ['src/a.ts'],
        },
      ],
    });
    harnessDb.setDispatchBrief(
      itemId,
      'D3 parent linked test brief that exceeds the fifty character minimum here.'
    );
  });

  afterEach(() => {
    db.prepare('DELETE FROM feature_items WHERE feature_list_id = ?').run(flId);
    db.prepare('DELETE FROM feature_lists WHERE id = ?').run(flId);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(plannerSessionId);
  });

  it('service input includes linkedSessionIds=[planner] and parentSessionId=planner', async () => {
    await dispatchAutoGenerator({
      featureListId: flId,
      featureItemId: itemId,
      brief: 'D3 parent linked test brief that exceeds the fifty character minimum here.',
      parentSessionId: plannerSessionId,
      projectPath: `/tmp/${flId}`,
    });
    expect(mockCreateSession).toHaveBeenCalledTimes(1);
    const [input] = mockCreateSession.mock.calls[0] as [
      { linkedSessionIds?: string[]; parentSessionId?: string },
    ];
    expect(input.linkedSessionIds).toEqual(expect.arrayContaining([plannerSessionId]));
    expect(input.parentSessionId).toBe(plannerSessionId);
  });

  it('service input omits parent fields gracefully when parentSessionId is empty', async () => {
    await dispatchAutoGenerator({
      featureListId: flId,
      featureItemId: itemId,
      brief: 'D3 brief without parent session, still must dispatch cleanly w/o crashing here.',
      parentSessionId: '',
      projectPath: `/tmp/${flId}`,
    });
    expect(mockCreateSession).toHaveBeenCalledTimes(1);
    const [input] = mockCreateSession.mock.calls[0] as [
      { linkedSessionIds?: string[]; parentSessionId?: string },
    ];
    expect(input.linkedSessionIds).toEqual([]);
    expect(input.parentSessionId).toBeUndefined();
  });
});
