import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';

/**
 * Regression: PGE Sprint 4 F-D3 — per-item evaluation approve must trigger
 * `dispatchAutoForResolvedItem(itemId, flId)`. Sprint 3 F-I8-2 only ran the
 * FL-level path; since deps usually hang off feature_item ids (not FL ids),
 * the FL-level path never matched and no Generator was ever auto-spawned.
 *
 * Also pins the `dispatchedThisCycle` Set dedupe: when the FL-level path
 * AND the per-item path both fire in the same evaluation cycle, the same
 * item must only be dispatched once.
 */

// ── DB path must be set BEFORE the harness module imports its connection ──
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

const { harnessDb } = await import('@server/harness/database/harness-db');
const { db } = await import('@server/database/connection');
const { dispatchAutoForResolvedItem } = await import('@server/harness/routes/harness');
const { clearAutoDispatchCycle } = await import('@server/harness/auto-dispatch');

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

interface CapturedBody {
  message?: string;
  [k: string]: unknown;
}

describe('Regression: PGE Sprint 4 F-D3 per-item auto-dispatch trigger', () => {
  let dispatchCalls: CapturedBody[] = [];
  const realFetch = global.fetch;

  beforeAll(() => {
    global.fetch = (async (_url: unknown, init?: { body?: string }) => {
      dispatchCalls.push(JSON.parse(init?.body ?? '{}'));
      return {
        status: 200,
        ok: true,
        text: async () => '',
        json: async () => ({ sessionId: `app-auto-${Date.now()}`, success: true }),
      } as unknown as Response;
    }) as typeof fetch;
  });

  afterAll(() => {
    global.fetch = realFetch;
  });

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

    dispatchCalls = [];
    clearAutoDispatchCycle();
    await dispatchAutoForResolvedItem(itemA, flId);

    expect(dispatchCalls.length).toBeGreaterThanOrEqual(1);
    const targetItemMentioned = dispatchCalls.some(
      (b) => typeof b.message === 'string' && b.message!.includes(itemB)
    );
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

    dispatchCalls = [];
    clearAutoDispatchCycle();
    // Simulate FL-level trigger AND per-item trigger firing in the same
    // evaluation cycle — both call into dispatchAutoForResolvedItem.
    await dispatchAutoForResolvedItem(itemA, flId);
    await dispatchAutoForResolvedItem(itemA, flId);

    const dispatchesForB = dispatchCalls.filter(
      (b) => typeof b.message === 'string' && b.message!.includes(itemB)
    );
    expect(dispatchesForB.length).toBe(1);

    cleanFl(flId, plannerSessionId);
  });
});
