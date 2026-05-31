import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { jest, describe, it, expect } from '@jest/globals';

import type {
  CreateSessionInput,
  CreateSessionResult,
} from '@server/services/session-orchestrator';

/**
 * Regression: PGE Sprint 4 F-D3 — per-item evaluation approve must trigger
 * `dispatchAutoForResolvedItem(itemId, flId)`. Sprint 3 F-I8-2 only ran the
 * FL-level path; since deps usually hang off feature_item ids (not FL ids),
 * the FL-level path never matched and no Generator was ever auto-spawned.
 *
 * Also pins the `dispatchedThisCycle` Set dedupe: when the FL-level path
 * AND the per-item path both fire in the same evaluation cycle, the same
 * item must only be dispatched once.
 *
 * Sprint 5 P2.8: the harness now invokes the session-orchestrator service
 * in-process instead of self-calling `fetch('http://localhost:.../api/...')`,
 * so we mock the orchestrator module via `jest.unstable_mockModule` BEFORE the
 * dynamic import resolves.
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
    appSessionId: `app-auto-${Date.now()}`,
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
const { dispatchAutoForResolvedItem } = await import('@server/harness/routes/harness');
const { clearAutoDispatchCycle } = await import('@server/harness/auto-dispatch');

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe('Regression: PGE Sprint 4 F-D3 per-item auto-dispatch trigger', () => {
  function cleanFl(flId: string, plannerSessionId: string) {
    db.prepare(
      'DELETE FROM harness_dependencies WHERE source_id = ? OR depends_on_id = ? OR source_id LIKE ? OR depends_on_id LIKE ?'
    ).run(flId, flId, `${flId}-%`, `${flId}-%`);
    db.prepare('DELETE FROM feature_items WHERE feature_list_id = ?').run(flId);
    db.prepare('DELETE FROM feature_lists WHERE id = ?').run(flId);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(plannerSessionId);
  }

  it('approving feature item A triggers auto-dispatch of dependent item B', async () => {
    const suffix = uniqueSuffix();
    const plannerSessionId = `f-d3pi-planner-${suffix}`;
    const flId = `fl-f-d3pi-${suffix}`;
    const itemA = `${flId}-1`;
    const itemB = `${flId}-2`;

    db.prepare(
      'INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)'
    ).run(plannerSessionId, `/tmp/d3pi-${suffix}`);
    harnessDb.createFeatureList({
      id: flId,
      sessionId: plannerSessionId,
      name: `D3 per-item test ${suffix}`,
      projectPath: `/tmp/d3pi-${suffix}`,
      features: [
        { name: 'A', scopeFiles: ['src/a.ts'] },
        { name: 'B', scopeFiles: ['src/b.ts'] },
      ],
    });
    harnessDb.setDispatchBrief(
      itemB,
      'Per-item test: when A approves, B should be auto-dispatched promptly enough.'
    );
    harnessDb.addDependency(
      `dep-${suffix}-1`,
      'feature_item',
      itemB,
      'feature_item',
      itemA,
      'auto_dispatch'
    );

    // Simulate the per-item approve path:
    harnessDb.updateFeature(itemA, { status: 'completed' }, `app-generator-a-${suffix}`);
    harnessDb.resolveAllDependentsOf('feature_item', itemA);

    mockCreateSession.mockClear();
    clearAutoDispatchCycle();
    await dispatchAutoForResolvedItem(itemA, flId);

    expect(mockCreateSession.mock.calls.length).toBeGreaterThanOrEqual(1);
    const targetItemMentioned = mockCreateSession.mock.calls.some((call) => {
      const input = call[0] as { message?: string };
      return typeof input.message === 'string' && input.message.includes(itemB);
    });
    expect(targetItemMentioned).toBe(true);

    cleanFl(flId, plannerSessionId);
  });

  it('the same item is not auto-dispatched twice via dedupe', async () => {
    const suffix = uniqueSuffix();
    const plannerSessionId = `f-d3d-planner-${suffix}`;
    const flId = `fl-f-d3d-${suffix}`;
    const itemA = `${flId}-1`;
    const itemB = `${flId}-2`;

    db.prepare(
      'INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)'
    ).run(plannerSessionId, `/tmp/d3d-${suffix}`);
    harnessDb.createFeatureList({
      id: flId,
      sessionId: plannerSessionId,
      name: `D3 dedupe test ${suffix}`,
      projectPath: `/tmp/d3d-${suffix}`,
      features: [
        { name: 'A', scopeFiles: ['src/a.ts'] },
        { name: 'B', scopeFiles: ['src/b.ts'] },
      ],
    });
    harnessDb.setDispatchBrief(
      itemB,
      'Dedup test: B has on_resolve=auto_dispatch; ensure only one dispatch happens here.'
    );
    harnessDb.addDependency(
      `dep-${suffix}-2`,
      'feature_item',
      itemB,
      'feature_item',
      itemA,
      'auto_dispatch'
    );
    harnessDb.updateFeature(itemA, { status: 'completed' }, `app-generator-a-${suffix}`);
    harnessDb.resolveAllDependentsOf('feature_item', itemA);

    mockCreateSession.mockClear();
    clearAutoDispatchCycle();
    // Simulate FL-level trigger AND per-item trigger firing in the same
    // evaluation cycle — both call into dispatchAutoForResolvedItem.
    await dispatchAutoForResolvedItem(itemA, flId);
    await dispatchAutoForResolvedItem(itemA, flId);

    const dispatchesForB = mockCreateSession.mock.calls.filter((call) => {
      const input = call[0] as { message?: string };
      return typeof input.message === 'string' && input.message.includes(itemB);
    });
    expect(dispatchesForB.length).toBe(1);

    cleanFl(flId, plannerSessionId);
  });
});
