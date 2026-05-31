import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from '@jest/globals';

/**
 * Regression: PGE Sprint 4 F-D2 — `dispatchAutoGenerator` envelope must
 * include the same role priming that human-dispatched Generators receive
 * (conventions / role brief / fix-context / dispatch brief). Sprint 3
 * F-I8-2 shipped a 4-line bare-bones envelope (`<role>generator</role>`
 * + `<feature-list>` + `<assigned-items>` + brief) which left
 * auto-dispatched Generators without the Mandatory Discipline section,
 * leading to spec-drift and scope violations in early Sprint 4 runs.
 *
 * F-D2 closes the loop by composing 4 distinct sections (Conventions,
 * Role Brief, Fix Context with scope_files, Task with dispatch brief).
 *
 * Symmetry with Python `mcp-server/harness_tools.py::create_generator`
 * is pinned by `test_generator_brief_parity_keywords_exist` in
 * `mcp-server/test_harness_tools.py` (added in the same commit).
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
  body: { message: string; projectPath: string; model: string };
}

describe('Regression: PGE Sprint 4 F-D2 dispatchAutoGenerator envelope', () => {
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
        json: async () => ({ sessionId: 'app-auto-spawn-test', success: true }),
      } as unknown as Response;
    }) as typeof fetch;
  });

  afterAll(() => {
    global.fetch = realFetch;
  });

  beforeEach(() => {
    captured = null;
    const suffix = uniqueSuffix();
    plannerSessionId = `f-d2-planner-${suffix}`;
    flId = `fl-f-d2-${suffix}`;
    itemId = `${flId}-1`;

    db.prepare(
      'INSERT OR IGNORE INTO app_sessions (app_session_id, project_path) VALUES (?, ?)'
    ).run(plannerSessionId, `/tmp/f-d2-${suffix}`);

    harnessDb.createFeatureList({
      id: flId,
      sessionId: plannerSessionId,
      name: `F-D2 envelope test ${suffix}`,
      projectPath: `/tmp/f-d2-${suffix}`,
      features: [
        {
          name: 'envelope test',
          brief: 'Implement the envelope-test feature with care.',
          scopeFiles: ['src/a.ts', 'src/b.ts'],
        },
      ],
    });
    harnessDb.setDispatchBrief(
      itemId,
      'This is the per-item dispatch brief used to seed the Generator initial message.'
    );
  });

  afterEach(() => {
    db.prepare('DELETE FROM feature_items WHERE feature_list_id = ?').run(flId);
    db.prepare('DELETE FROM feature_lists WHERE id = ?').run(flId);
    db.prepare('DELETE FROM app_sessions WHERE app_session_id = ?').run(plannerSessionId);
  });

  it('built envelope contains conventions, role-brief, fix-context (scope_files), and dispatch brief sections', async () => {
    const newSid = await dispatchAutoGenerator({
      featureListId: flId,
      featureItemId: itemId,
      brief: 'This is the per-item dispatch brief used to seed the Generator initial message.',
      parentSessionId: plannerSessionId,
      projectPath: `/tmp/${flId}`,
    });

    expect(newSid).toBeTruthy();
    expect(captured).toBeTruthy();
    const message = String(captured?.body.message ?? '');

    // Conventions section (extracted from generator.md "Mandatory Discipline" heading)
    expect(message).toMatch(/Mandatory Discipline/);
    // Role-brief keyword (safe_commit primitive name appears in inline brief)
    expect(message).toMatch(/safe_commit/);
    // Fix-context section: scope_files listed
    expect(message).toMatch(/src\/a\.ts/);
    expect(message).toMatch(/src\/b\.ts/);
    // Dispatch brief itself reproduced
    expect(message).toContain('per-item dispatch brief');
    // Section headings present
    expect(message).toMatch(/## Conventions/);
    expect(message).toMatch(/## Role Brief/);
    expect(message).toMatch(/## Fix Context/);
    expect(message).toMatch(/## Task/);
    // Length floor (80% of human-baseline ~2000 chars ≈ 1500)
    expect(message.length).toBeGreaterThanOrEqual(1500);
  });
});
