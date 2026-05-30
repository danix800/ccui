import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { jest, beforeEach, afterEach, describe, it, expect } from '@jest/globals';

/**
 * Regression: PGE F-I8 — when an evaluation report is submitted with
 * `recommendation=approve` for a feature list, the harness should proactively
 * notify the FL's Planner about feature items that JUST became dispatchable
 * (their dependencies are now all satisfied). The notification is delivered
 * via the existing internal `send_msg` HTTP API. Multiple newly-unblocked
 * items must be merged into a single message ("ready to dispatch: <id1>,
 * <id2>"). The behaviour can be opted out per-FL via `auto_dispatch_notify`.
 *
 * Test strategy: drive `notifyPlannerOfUnblockedItems` in-process by pointing
 * the harness DB connection at the test-server's SQLite file and spying on
 * `global.fetch`. Each test seeds an isolated FL + items + dependencies in a
 * `beforeEach`, exercises the notify path, then unseeds everything in
 * `afterEach` so no rows leak between cases or into other suites.
 */

// ── DB path must be set BEFORE the harness module imports its connection ──
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

// Dynamic imports so the env override above takes effect before connection.ts
// runs `new Database(DB_PATH)`. Using top-level `import` would race the env
// assignment.
const { harnessDb } = await import('@server/harness/database/harness-db');
const { notifyPlannerOfUnblockedItems } = await import('@server/harness/routes/harness');
const { db } = await import('@server/database/connection');

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

interface FixtureContext {
  suffix: string;
  flId: string;
  itemA: string; // dependency target (will be completed)
  itemB: string; // depends on A (pending)
  itemC: string; // also depends on A (pending)
  itemD: string; // depends on a non-completed item (must NOT unblock)
  itemE: string; // depends on nothing (pre-existing pending; must NOT be reported)
  plannerSessionId: string;
  plannerProjectPath: string;
}

function seedFixture(opts?: { autoDispatchNotify?: boolean }): FixtureContext {
  const suffix = uniqueSuffix();
  const plannerSessionId = `f-i8-planner-${suffix}`;
  const plannerProjectPath = `/tmp/f-i8-planner-${suffix}`;

  db.prepare('INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)').run(
    plannerSessionId,
    plannerProjectPath
  );

  const flId = `fl-f-i8-${suffix}`;
  harnessDb.createFeatureList({
    id: flId,
    sessionId: plannerSessionId,
    name: `F-I8 Regression ${suffix}`,
    features: [
      { name: 'item-a' }, // seq 1 — will be completed
      { name: 'item-b' }, // seq 2 — pending, depends on a
      { name: 'item-c' }, // seq 3 — pending, depends on a
      { name: 'item-d' }, // seq 4 — pending, depends on item that stays pending
      { name: 'item-e' }, // seq 5 — pending, NO deps (not reported by find)
    ],
    autoDispatchNotify: opts?.autoDispatchNotify,
  });

  const itemA = `${flId}-1`;
  const itemB = `${flId}-2`;
  const itemC = `${flId}-3`;
  const itemD = `${flId}-4`;
  const itemE = `${flId}-5`;

  harnessDb.addDependency(`dep-${suffix}-b-a`, 'feature_item', itemB, 'feature_item', itemA);
  harnessDb.addDependency(`dep-${suffix}-c-a`, 'feature_item', itemC, 'feature_item', itemA);
  // item-d depends on item-e which we leave PENDING; even though item-a
  // ("just approved") is unrelated, item-d must NOT be reported as unblocked.
  harnessDb.addDependency(`dep-${suffix}-d-e`, 'feature_item', itemD, 'feature_item', itemE);

  // Mark item-a as completed so `findUnblockedFeatures(flId, itemA)` returns
  // every pending item whose deps are now fully satisfied.
  harnessDb.updateFeature(itemA, { status: 'completed' });

  return {
    suffix,
    flId,
    itemA,
    itemB,
    itemC,
    itemD,
    itemE,
    plannerSessionId,
    plannerProjectPath,
  };
}

function teardownFixture(fx: FixtureContext): void {
  db.prepare('DELETE FROM harness_dependencies WHERE source_id LIKE ? OR depends_on_id LIKE ?').run(
    `${fx.flId}%`,
    `${fx.flId}%`
  );
  db.prepare('DELETE FROM harness_events WHERE feature_list_id = ?').run(fx.flId);
  db.prepare('DELETE FROM harness_reports WHERE feature_list_id = ?').run(fx.flId);
  db.prepare('DELETE FROM feature_items WHERE feature_list_id = ?').run(fx.flId);
  db.prepare('DELETE FROM feature_lists WHERE id = ?').run(fx.flId);
  db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(fx.plannerSessionId);
}

describe('Regression: PGE F-I8 dependency-unblock planner notification', () => {
  let fetchSpy: jest.SpiedFunction<typeof fetch>;
  let fixture: FixtureContext;

  beforeEach(() => {
    fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async () => {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    if (fixture) {
      teardownFixture(fixture);
    }
  });

  it('findUnblockedFeatures returns only newly-dispatchable pending items', () => {
    fixture = seedFixture();
    const unblocked = harnessDb.findUnblockedFeatures(fixture.flId, fixture.itemA);
    const ids = unblocked.map((u) => u.id).sort();
    expect(ids).toEqual([fixture.itemB, fixture.itemC].sort());
    // item-d depends on item-e (still pending) → not unblocked
    expect(ids).not.toContain(fixture.itemD);
    // item-e has no deps → not "unblocked BY itemA"
    expect(ids).not.toContain(fixture.itemE);
  });

  it('merges multiple newly-dispatchable items into a single ready-to-dispatch send_msg', async () => {
    fixture = seedFixture();

    await notifyPlannerOfUnblockedItems(fixture.flId);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(new RegExp(`/api/internal/sessions/${fixture.plannerSessionId}/message$`));
    expect(init.method).toBe('POST');
    const body = JSON.parse(String(init.body)) as { projectPath: string; message: string };
    expect(body.projectPath).toBe(fixture.plannerProjectPath);
    expect(body.message).toMatch(/ready to dispatch/);
    // Both unblocked item IDs present in the single merged message.
    expect(body.message).toContain(fixture.itemB);
    expect(body.message).toContain(fixture.itemC);
    // The unrelated still-blocked item must NOT be advertised.
    expect(body.message).not.toContain(fixture.itemD);
    // The independent pending item must NOT be advertised.
    expect(body.message).not.toContain(fixture.itemE);
  });

  it('skips notification when fl.auto_dispatch_notify is false', async () => {
    fixture = seedFixture({ autoDispatchNotify: false });
    expect(harnessDb.getAutoDispatchNotify(fixture.flId)).toBe(false);

    await notifyPlannerOfUnblockedItems(fixture.flId);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not notify when no pending items are unblocked', async () => {
    fixture = seedFixture();
    // Mark every pending item as completed so nothing remains dispatchable.
    for (const id of [fixture.itemB, fixture.itemC, fixture.itemD, fixture.itemE]) {
      harnessDb.updateFeature(id, { status: 'completed' });
    }

    await notifyPlannerOfUnblockedItems(fixture.flId);

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
