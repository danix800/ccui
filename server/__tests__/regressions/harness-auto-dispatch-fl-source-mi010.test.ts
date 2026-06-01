import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { jest, describe, it, expect, beforeEach } from '@jest/globals';

import type {
  CreateSessionInput,
  CreateSessionResult,
} from '@server/services/session-orchestrator';

/**
 * Regression: MI-010 — auto-dispatch silently no-ops when dep's source_type
 * is 'feature_list'. Before fix, computeAutoDispatchCandidates called
 * getFeatureItem(flId) which returned undefined and skipped without warning.
 *
 * Acceptance: FL-A depends_on FL-B with on_resolve='auto_dispatch'; when
 * FL-B is approved, the orchestrator should be invoked to start the first
 * pending feature_item under FL-A.
 */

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
    requestId: 'req-mi010',
    sessionId: null,
    appSessionId: 'app-mi010',
    projectPath: '/tmp/proj',
    provider: 'claude' as const,
    message: 'started',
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
const { dispatchAutoForResolvedFeatureList } = await import('@server/harness/routes/harness');
const { clearAutoDispatchCycle } = await import('@server/harness/auto-dispatch');

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe('MI-010: FL-level auto_dispatch dep', () => {
  beforeEach(() => {
    mockCreateSession.mockClear();
    clearAutoDispatchCycle();
  });

  it('dispatches Generator on FL-A first pending item when FL-B is approved', async () => {
    const suffix = uniqueSuffix();
    const plannerSessionId = `sess-parent-mi010-${suffix}`;
    const flAId = `fl-a-mi010-${suffix}`;
    const flBId = `fl-b-mi010-${suffix}`;
    const brief =
      'A self-contained dispatch brief that is definitely more than fifty chars long. Provides the Generator with everything it needs to execute item A1 standalone.';

    db.prepare(
      'INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)'
    ).run(plannerSessionId, '/tmp/proj');

    harnessDb.createFeatureList({
      id: flAId,
      sessionId: plannerSessionId,
      projectPath: '/tmp/proj',
      name: 'fl-a-mi010',
      maxIterations: 3,
      features: [
        {
          name: 'a-item-1',
          acceptanceCriteria: 'a',
          dispatchBrief: brief,
        },
      ],
    });

    harnessDb.createFeatureList({
      id: flBId,
      sessionId: plannerSessionId,
      projectPath: '/tmp/proj',
      name: 'fl-b-mi010',
      maxIterations: 3,
      features: [{ name: 'b-item-1', acceptanceCriteria: 'b' }],
    });

    const depId = `dep-mi010-${suffix}`;
    harnessDb.addDependency(depId, 'feature_list', flAId, 'feature_list', flBId, 'auto_dispatch');

    // Approve FL-B → resolves the dep.
    harnessDb.resolveAllDependentsOf('feature_list', flBId);

    // Now ask the auto-dispatch hot path to act on the resolved FL.
    await dispatchAutoForResolvedFeatureList(flBId);

    expect(mockCreateSession).toHaveBeenCalledTimes(1);
    const call = mockCreateSession.mock.calls[0][0];
    // Brief is passed via initialMessage / role — check it carries the item-A brief.
    expect(JSON.stringify(call)).toContain('self-contained dispatch brief');

    // Cleanup
    db.prepare(
      'DELETE FROM harness_dependencies WHERE source_id IN (?, ?) OR depends_on_id IN (?, ?)'
    ).run(flAId, flBId, flAId, flBId);
    db.prepare('DELETE FROM feature_items WHERE feature_list_id IN (?, ?)').run(flAId, flBId);
    db.prepare('DELETE FROM feature_lists WHERE id IN (?, ?)').run(flAId, flBId);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(plannerSessionId);
  });
});
