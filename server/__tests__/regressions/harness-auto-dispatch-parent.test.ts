import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from '@jest/globals';

/**
 * Regression: PGE Sprint 4 F-D3 — `dispatchAutoGenerator` POST body must
 * propagate the Planner session id as both `parentAppSessionId` and inside
 * `linkedSessionIds` so the spawned Generator can `send_msg` back to its
 * Planner and the UI nests the spawn under the parent session. Sprint 3
 * F-I8-2 shipped without either field; F-D2 enriched the envelope text
 * but left the POST body bare. F-D3 closes the loop.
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
const { dispatchAutoGenerator } = await import('@server/harness/routes/harness');

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

interface CapturedRequest {
  url: string;
  body: Record<string, unknown>;
}

describe('Regression: PGE Sprint 4 F-D3 dispatchAutoGenerator parent/linked propagation', () => {
  let captured: CapturedRequest | null;
  const realFetch = global.fetch;

  let flId: string;
  let itemId: string;
  let plannerSessionId: string;

  beforeAll(() => {
    global.fetch = (async (url: unknown, init?: { body?: string }) => {
      captured = {
        url: String(url),
        body: JSON.parse(init?.body ?? '{}'),
      };
      return {
        status: 200,
        ok: true,
        text: async () => '',
        json: async () => ({ sessionId: 'app-auto-spawn-d3', success: true }),
      } as unknown as Response;
    }) as typeof fetch;
  });

  afterAll(() => {
    global.fetch = realFetch;
  });

  beforeEach(() => {
    captured = null;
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

  it('POST body includes linkedSessionIds=[planner] and parentAppSessionId=planner', async () => {
    await dispatchAutoGenerator({
      featureListId: flId,
      featureItemId: itemId,
      brief: 'D3 parent linked test brief that exceeds the fifty character minimum here.',
      parentSessionId: plannerSessionId,
      projectPath: `/tmp/${flId}`,
    });
    expect(captured).toBeTruthy();
    const body = captured?.body ?? {};
    expect(body.linkedSessionIds).toEqual(expect.arrayContaining([plannerSessionId]));
    expect(body.parentAppSessionId).toBe(plannerSessionId);
  });

  it('POST body omits parent fields gracefully when parentSessionId is empty', async () => {
    await dispatchAutoGenerator({
      featureListId: flId,
      featureItemId: itemId,
      brief: 'D3 brief without parent session, still must dispatch cleanly w/o crashing here.',
      parentSessionId: '',
      projectPath: `/tmp/${flId}`,
    });
    expect(captured).toBeTruthy();
    const body = captured?.body ?? {};
    expect(body.linkedSessionIds).toEqual([]);
    expect(body.parentAppSessionId).toBeUndefined();
  });
});
