import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';

/**
 * Regression: PGE Sprint 4 F-D1 — `feature_items.dispatch_brief` column has
 * been wired since Sprint 3 F-I8-2 but had no write path: no MCP tool and no
 * HTTP route persisted into it. As a result, auto-dispatch (F-I8-2) silently
 * fell back to notify-only because `getFeatureItem(itemId).dispatch_brief`
 * was always NULL.
 *
 * F-D1 closes the loop by exposing `harnessDb.setDispatchBrief(itemId, brief)`
 * so both the PUT `/harness/feature-items/:featureId` route and the MCP tool
 * `update_feature(dispatch_brief=...)` can persist briefs Planners type up
 * for unattended Generator re-dispatch.
 *
 * This file only covers the DB primitive (`setDispatchBrief`). The HTTP path
 * is covered by the existing harness suite + the Python `update_feature`
 * tests in `mcp-server/test_harness_tools.py::test_update_feature_writes_dispatch_brief`.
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

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe('Regression: PGE Sprint 4 F-D1 dispatch_brief write path', () => {
  let flId: string;
  let itemId: string;
  let plannerSessionId: string;

  beforeEach(() => {
    const suffix = uniqueSuffix();
    plannerSessionId = `f-d1-planner-${suffix}`;
    flId = `fl-f-d1-${suffix}`;
    itemId = `${flId}-1`;

    db.prepare(
      'INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)'
    ).run(plannerSessionId, `/tmp/f-d1-${suffix}`);

    harnessDb.createFeatureList({
      id: flId,
      sessionId: plannerSessionId,
      name: `F-D1 Regression ${suffix}`,
      features: [{ name: 'item1' }],
    });
  });

  afterEach(() => {
    db.prepare('DELETE FROM feature_items WHERE feature_list_id = ?').run(flId);
    db.prepare('DELETE FROM feature_lists WHERE id = ?').run(flId);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(plannerSessionId);
  });

  it('setDispatchBrief writes a value getFeatureItem can read', () => {
    const brief =
      'This is the auto-dispatch brief, long enough to clear the 50-char minimum gate easily.';
    harnessDb.setDispatchBrief(itemId, brief);
    const row = harnessDb.getFeatureItem(itemId);
    expect(row?.dispatch_brief).toBe(brief);
  });

  it('overwriting via setDispatchBrief replaces the previous value', () => {
    harnessDb.setDispatchBrief(
      itemId,
      'first version of the dispatch brief that meets the fifty char minimum.'
    );
    harnessDb.setDispatchBrief(
      itemId,
      'second version of the dispatch brief that meets the fifty char minimum.'
    );
    const row = harnessDb.getFeatureItem(itemId);
    expect(row?.dispatch_brief).toMatch(/^second version/);
  });
});
