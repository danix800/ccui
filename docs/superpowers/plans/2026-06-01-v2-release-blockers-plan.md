# V2 Release Blockers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the 5 release blockers (MI-013, MI-010, MI-009, MI-002, MI-016) so `feature/pge-v2-upgrade` can merge to `main`.

**Architecture:** Each bug = one self-contained task group = one Generator dispatch. TDD: write failing regression test → implement → green → `npm run check` → `safe_commit`. All 5 groups are independent (disjoint code regions); they can dispatch in parallel.

**Tech Stack:** TypeScript backend (Jest regression tests), Python MCP server (pytest), better-sqlite3.

**Spec:** `docs/superpowers/specs/2026-06-01-v2-release-blockers-design.md`

---

## Task Group 1 (MI-013) — Regression test: fresh DB has v2 columns

**Files:**

- Create: `server/__tests__/regressions/db-init-feature-lists-v2-columns.test.ts`

### Task 1.1: Write the test

- [ ] **Step 1: Author the regression test**

`server/__tests__/regressions/db-init-feature-lists-v2-columns.test.ts`:

```ts
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { describe, it, expect, afterEach } from '@jest/globals';

/**
 * Regression: MI-013 — V2 acceptance E4 reported feature_lists missing
 * `spec_ref` and `auto_dispatch_notify` after a fresh schema replay. The
 * columns are now in init.sql; this test pins them so a future refactor
 * cannot silently drop them again.
 */
describe('init.sql feature_lists v2 columns (MI-013)', () => {
  let tmpDir: string;
  let dbPath: string;
  let db: Database.Database;

  afterEach(() => {
    try {
      db?.close();
    } catch {
      /* ignore */
    }
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('exposes spec_ref and auto_dispatch_notify on fresh init', () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccui-mi013-'));
    dbPath = path.join(tmpDir, 'auth.db');

    const initSql = fs.readFileSync(
      path.join(__dirname, '..', '..', 'database', 'init.sql'),
      'utf8'
    );
    db = new Database(dbPath);
    db.exec(initSql);

    const cols = db.prepare("PRAGMA table_info('feature_lists')").all() as Array<{ name: string }>;
    const names = cols.map((c) => c.name);

    expect(names).toContain('spec_ref');
    expect(names).toContain('auto_dispatch_notify');
  });
});
```

- [ ] **Step 2: Run the test to verify it passes immediately**

```bash
npm run test:backend -- --testPathPattern db-init-feature-lists-v2-columns
```

Expected: PASS (code is already fixed). The test guards against future regressions.

- [ ] **Step 3: Sanity-check failure mode**

Temporarily remove the `spec_ref` line from `server/database/init.sql`, rerun the test, expect FAIL. Restore the line. Do **not** commit the deletion.

- [ ] **Step 4: `npm run check`**

```bash
npm run check
```

Expected: all green.

- [ ] **Step 5: `safe_commit`**

Files to commit: `server/__tests__/regressions/db-init-feature-lists-v2-columns.test.ts`.

Commit message:

```
test(regressions): pin feature_lists v2 columns [MI-013]

Guards spec_ref + auto_dispatch_notify against future drops.
Originally reported by V2 acceptance acc-E4; columns were already
present on feature/pge-v2-upgrade — this test makes that durable.
```

---

## Task Group 2 (MI-010) — Auto-dispatch FL-level dep

**Files:**

- Modify: `server/harness/database/harness-db.ts:1752-1765` (extend `getDependenciesByTarget` return shape with `source_type`)
- Modify: `server/harness/auto-dispatch.ts:81-106` (branch on `source_type`)
- Create: `server/__tests__/regressions/harness-auto-dispatch-fl-source-mi010.test.ts`

### Task 2.1: Failing regression test

- [ ] **Step 1: Author the regression test**

Use `server/__tests__/regressions/harness-auto-dispatch-per-item.test.ts` as the template for db setup and orchestrator mocking. Then add this case:

`server/__tests__/regressions/harness-auto-dispatch-fl-source-mi010.test.ts`:

```ts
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
const { dispatchAutoForResolvedFeatureList } = await import('@server/harness/routes/harness');

describe('MI-010: FL-level auto_dispatch dep', () => {
  beforeEach(() => {
    mockCreateSession.mockClear();
  });

  it('dispatches Generator on FL-A first pending item when FL-B is approved', async () => {
    const flAId = `fl-a-mi010-${Date.now()}`;
    const flBId = `fl-b-mi010-${Date.now()}`;
    const brief =
      'A self-contained dispatch brief that is definitely more than fifty chars long. Provides the Generator with everything it needs to execute item A1 standalone.';

    const flA = harnessDb.createFeatureList({
      id: flAId,
      sessionId: 'sess-parent',
      projectPath: '/tmp/proj',
      name: 'fl-a-mi010',
      maxIterations: 3,
      features: [
        {
          name: 'a-item-1',
          acceptanceCriteria: ['a'],
          dispatchBrief: brief,
        },
      ],
    });

    harnessDb.createFeatureList({
      id: flBId,
      sessionId: 'sess-parent',
      projectPath: '/tmp/proj',
      name: 'fl-b-mi010',
      maxIterations: 3,
      features: [{ name: 'b-item-1', acceptanceCriteria: ['b'] }],
    });

    const depId = `dep-mi010-${Date.now()}`;
    harnessDb.addDependency(depId, 'feature_list', flAId, 'feature_list', flBId, 'auto_dispatch');

    // Approve FL-B → resolves the dep.
    harnessDb.resolveAllDependentsOf('feature_list', flBId);

    // Now ask the auto-dispatch hot path to act on the resolved FL.
    await dispatchAutoForResolvedFeatureList(flBId);

    expect(mockCreateSession).toHaveBeenCalledTimes(1);
    const call = mockCreateSession.mock.calls[0][0];
    // Brief is passed via initialMessage / role — check it carries the item-A brief.
    expect(JSON.stringify(call)).toContain('self-contained dispatch brief');
  });
});
```

(If `dispatchAutoForResolvedFeatureList` doesn't exist yet, add it as part of the implementation step. See Step 4.)

- [ ] **Step 2: Run test, expect failure**

```bash
npm run test:backend -- --testPathPattern harness-auto-dispatch-fl-source-mi010
```

Expected: FAIL (export missing or no candidate produced; `mockCreateSession` never called).

### Task 2.2: Extend `getDependenciesByTarget`

- [ ] **Step 3: Add `source_type` to return rows**

In `server/harness/database/harness-db.ts:1752-1765`, change SELECT to include `source_type`:

```ts
getDependenciesByTarget(
  targetId: string
): Array<{ source_id: string; source_type: string; on_resolve: string; resolved_at: string | null }> {
  const rows = db
    .prepare(
      "SELECT source_id, source_type, COALESCE(on_resolve, 'notify') AS on_resolve, status FROM harness_dependencies WHERE depends_on_id = ? AND deleted_at IS NULL"
    )
    .all(targetId) as Array<{ source_id: string; source_type: string; on_resolve: string; status: string }>;
  return rows.map((row) => ({
    source_id: row.source_id,
    source_type: row.source_type,
    on_resolve: row.on_resolve,
    resolved_at: row.status === 'resolved' ? new Date().toISOString() : null,
  }));
},
```

### Task 2.3: Branch on `source_type` in compute

- [ ] **Step 4: Update `computeAutoDispatchCandidates`**

In `server/harness/auto-dispatch.ts`, rewrite the loop:

```ts
export function computeAutoDispatchCandidates(input: ComputeInput): AutoDispatchCandidate[] {
  if (input.allResolvedNotify) return [];
  const out: AutoDispatchCandidate[] = [];
  const deps = harnessDb.getDependenciesByTarget?.(input.resolvedFeatureId) ?? [];
  for (const dep of deps) {
    if (dep.on_resolve !== 'auto_dispatch') continue;
    const sourceDeps = harnessDb.getDependenciesBySource?.(dep.source_id) ?? [];
    const allResolved = sourceDeps.every((d) => d.resolved_at !== null);
    if (!allResolved) continue;

    if (dep.source_type === 'feature_item') {
      const item = harnessDb.getFeatureItem?.(dep.source_id);
      if (!item || item.status !== 'pending') continue;
      if (!item.dispatch_brief) {
        log.warn(
          `auto-dispatch skip: ${dep.source_id} has on_resolve=auto_dispatch but no dispatch_brief`
        );
        continue;
      }
      out.push({
        featureId: dep.source_id,
        dispatchBrief: item.dispatch_brief,
        parentSessionId: '',
        projectPath: '',
      });
      continue;
    }

    if (dep.source_type === 'feature_list') {
      // Source is an FL: target its first pending item with a brief.
      // `getFeatureList(...).items` does not expose dispatch_brief (see
      // toFeatureItem at harness-db.ts:357), so query the items table directly.
      const itemRows = db
        .prepare(
          `SELECT id, dispatch_brief
             FROM feature_items
             WHERE feature_list_id = ? AND status = 'pending' AND deleted_at IS NULL
             ORDER BY seq
             LIMIT 1`
        )
        .all(dep.source_id) as Array<{ id: string; dispatch_brief: string | null }>;
      const target = itemRows[0];
      if (!target || !target.dispatch_brief) {
        log.warn(
          `auto-dispatch skip: FL ${dep.source_id} has on_resolve=auto_dispatch but no pending item with dispatch_brief`
        );
        continue;
      }
      out.push({
        featureId: target.id,
        dispatchBrief: target.dispatch_brief,
        parentSessionId: '',
        projectPath: '',
      });
      continue;
    }

    log.warn(`auto-dispatch skip: unknown source_type=${dep.source_type} src=${dep.source_id}`);
  }
  return out;
}
```

Add `import { db } from '@server/database/connection';` at the top of `auto-dispatch.ts` if not already present.

### Task 2.4: Wire `dispatchAutoForResolvedFeatureList`

- [ ] **Step 5: Add the FL-level entry point in routes**

In `server/harness/routes/harness.ts`, alongside `dispatchAutoForResolvedItem` (~line 371), add:

```ts
export async function dispatchAutoForResolvedFeatureList(resolvedFlId: string): Promise<void> {
  const candidates = computeAutoDispatchCandidates({ resolvedFeatureId: resolvedFlId });
  for (const cand of candidates) {
    if (!claimAutoDispatch(cand.featureId)) continue;
    // Resolve owning FL via the feature_item row directly.
    const ownerRow = db
      .prepare('SELECT feature_list_id FROM feature_items WHERE id = ? AND deleted_at IS NULL')
      .get(cand.featureId) as { feature_list_id: string } | undefined;
    if (!ownerRow) continue;
    const fl = harnessDb.getFeatureList?.(ownerRow.feature_list_id);
    if (!fl) continue;
    await dispatchAutoGenerator({
      featureListId: fl.id,
      featureItemId: cand.featureId,
      brief: cand.dispatchBrief,
      parentSessionId: fl.sessionId,
      projectPath: fl.projectPath ?? '',
    });
  }
}
```

(`db` is already imported at the top of `harness.ts`; if not, add `import { db } from '@server/database/connection';`.)

Then locate the call site of `resolveAllDependentsOf('feature_list', ...)` (likely in the FL-approval route — search for `'feature_list'` near `resolveAllDependentsOf`) and after the resolve call, invoke `dispatchAutoForResolvedFeatureList(flId).catch((e)=>log.warn(...))`. If no such call site exists yet (FL approval is manual UI-driven), document it and ensure the test invokes the function directly (the test already does).

- [ ] **Step 6: Re-run test, expect pass**

```bash
npm run test:backend -- --testPathPattern harness-auto-dispatch-fl-source-mi010
```

Expected: PASS. Also rerun `harness-auto-dispatch-per-item.test.ts` and `harness-auto-dispatch-parent.test.ts`, expect both still pass.

- [ ] **Step 7: `npm run check`**

```bash
npm run check
```

Expected: all green.

- [ ] **Step 8: `safe_commit`**

Files: `server/harness/database/harness-db.ts`, `server/harness/auto-dispatch.ts`, `server/harness/routes/harness.ts`, `server/__tests__/regressions/harness-auto-dispatch-fl-source-mi010.test.ts`.

Commit:

```
fix(harness): honor source_type='feature_list' in auto-dispatch [MI-010]

Before: computeAutoDispatchCandidates only inspected feature_item sources;
FL-level add_dep(on_resolve='auto_dispatch') was a silent no-op. Now branches
on source_type and targets the FL's first pending item with a dispatch_brief.
Regression test covers FL→FL dep + assertion the orchestrator is invoked.
```

---

## Task Group 3 (MI-009) — fl_delete lock cascade + report_gen tolerance

**Files:**

- Modify: `server/harness/database/harness-db.ts:1958-2012` (`softDeleteFeatureList`)
- Modify: `server/harness/routes/harness.ts` (`POST /api/internal/harness/reports` — section that returns 404 on deleted FL; search for the FL-existence guard)
- Create: `server/__tests__/regressions/harness-fl-delete-lock-release-mi009.test.ts`
- Create: `server/__tests__/regressions/harness-report-gen-on-deleted-fl-mi009.test.ts`

### Task 3.1: Failing test for cascade lock release

- [ ] **Step 1: Author the lock-release test**

```ts
// server/__tests__/regressions/harness-fl-delete-lock-release-mi009.test.ts
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, it, expect } from '@jest/globals';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

const { harnessDb } = await import('@server/harness/database/harness-db');
const { db } = await import('@server/database/connection');

/**
 * Regression: MI-009 — fl_delete left feature_items.locked_by /
 * locked_at / assigned_session_id set, so owner Generators perpetually
 * thought they held the lock. Now softDeleteFeatureList clears those
 * fields in the same transaction.
 */
describe('MI-009: fl_delete cascades lock release', () => {
  it('clears locked_by/locked_at/assigned_session_id on all items', () => {
    const flId = `fl-mi009-locks-${Date.now()}`;
    harnessDb.createFeatureList({
      id: flId,
      sessionId: 'sess-parent',
      projectPath: '/tmp/proj',
      name: 'fl-mi009-locks',
      maxIterations: 3,
      features: [
        { name: 'i1', acceptanceCriteria: ['a'] },
        { name: 'i2', acceptanceCriteria: ['a'] },
      ],
    });
    const fl = harnessDb.getFeatureList(flId)!;
    const items = fl.items;

    // Simulate items locked by some Generator session.
    db.prepare(
      "UPDATE feature_items SET locked_by = 'app-gen-x', locked_at = CURRENT_TIMESTAMP, assigned_session_id = 'app-gen-x' WHERE id = ?"
    ).run(items[0].id);
    db.prepare(
      "UPDATE feature_items SET locked_by = 'app-gen-x', locked_at = CURRENT_TIMESTAMP, assigned_session_id = 'app-gen-x' WHERE id = ?"
    ).run(items[1].id);

    harnessDb.softDeleteFeatureList(flId);

    const rows = db
      .prepare(
        'SELECT locked_by, locked_at, assigned_session_id FROM feature_items WHERE feature_list_id = ?'
      )
      .all(flId) as Array<{
      locked_by: string | null;
      locked_at: string | null;
      assigned_session_id: string | null;
    }>;
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.locked_by).toBeNull();
      expect(row.locked_at).toBeNull();
      expect(row.assigned_session_id).toBeNull();
    }
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

```bash
npm run test:backend -- --testPathPattern harness-fl-delete-lock-release-mi009
```

Expected: FAIL — `locked_by` is still `'app-gen-x'`.

### Task 3.2: Implement cascade

- [ ] **Step 3: Add lock-clear statement inside the transaction**

In `server/harness/database/harness-db.ts:1958-2012`, inside the `db.transaction(() => {...})` body, **before** the existing `UPDATE feature_items SET deleted_at = ?` line, add:

```ts
const lockClearResult = db
  .prepare(
    'UPDATE feature_items SET locked_by = NULL, locked_at = NULL, assigned_session_id = NULL WHERE feature_list_id = ? AND deleted_at IS NULL'
  )
  .run(featureListId) as RunResult;
log.debug('feature_items locks cleared on FL delete', {
  featureListId,
  cleared: lockClearResult.changes,
});
```

- [ ] **Step 4: Re-run test, expect pass**

```bash
npm run test:backend -- --testPathPattern harness-fl-delete-lock-release-mi009
```

Expected: PASS.

### Task 3.3: Failing test for report_gen on deleted FL

- [ ] **Step 5: Find the FL-existence guard**

Search `server/harness/routes/harness.ts` for the `POST /api/internal/harness/reports` handler (around the `router.post(...'/reports'...)`) and locate the check that 404s when the FL is missing/soft-deleted. Read it; you'll likely see something like:

```ts
const fl = harnessDb.getFeatureList(featureListId);
if (!fl) return res.status(404).json({ error: 'Feature list not found' });
```

We need to (a) still allow `type='completion'` when the FL is soft-deleted, (b) keep `type='evaluation'` strict.

- [ ] **Step 6: Author the test**

```ts
// server/__tests__/regressions/harness-report-gen-on-deleted-fl-mi009.test.ts
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { jest, describe, it, expect } from '@jest/globals';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

jest.unstable_mockModule('@server/services/session-orchestrator', () => ({
  getSessionOrchestrator: () => ({
    createSession: jest.fn(),
    sendMessage: jest.fn(),
    getPendingRequest: jest.fn(),
    setBroadcaster: jest.fn(),
  }),
}));

const { harnessDb } = await import('@server/harness/database/harness-db');
const { createHarnessRouter } = await import('@server/harness/routes/harness');

/**
 * Regression: MI-009 — after fl_delete, a Generator that has already
 * finished its work should still be able to land its completion report.
 * Acceptance:
 *   - report_gen(type=completion, featureListId=<deleted-fl>) → 201
 *   - report_gen(type=evaluation, featureListId=<deleted-fl>) → 404
 */
describe('MI-009: report_gen tolerates soft-deleted FL', () => {
  it('accepts completion report on deleted FL; rejects evaluation', async () => {
    const flId = `fl-mi009-report-${Date.now()}`;
    harnessDb.createFeatureList({
      id: flId,
      sessionId: 'sess-parent',
      projectPath: '/tmp/proj',
      name: 'fl-mi009-report',
      maxIterations: 3,
      features: [{ name: 'i1', acceptanceCriteria: ['a'] }],
    });
    harnessDb.softDeleteFeatureList(flId);

    const express = (await import('express')).default;
    const app = express();
    app.use(express.json());
    app.use('/', createHarnessRouter({} as any));
    const request = (await import('supertest')).default;

    const completion = await request(app)
      .post('/harness/reports')
      .send({
        id: `rpt-mi009-${Date.now()}`,
        sessionId: 'app-gen-mi009',
        type: 'completion',
        payload: { status: 'completed', selfEvaluation: 'done' },
        featureListId: flId,
      });
    expect(completion.status).toBe(201);

    const evaluation = await request(app)
      .post('/harness/reports')
      .send({
        id: `rpt-mi009-eval-${Date.now()}`,
        sessionId: 'app-eval-mi009',
        type: 'evaluation',
        payload: { recommendation: 'approve' },
        featureListId: flId,
      });
    expect(evaluation.status).toBe(404);
  });
});
```

If `supertest` is not in `devDependencies`, add it via `npm install --save-dev supertest @types/supertest`.

If `createHarnessRouter` requires non-trivial dependencies, build a minimal stub for `HarnessDependencies` rather than `{} as any` — read the interface (line 103-117 of `harness.ts`) and pass jest mocks for each required field.

- [ ] **Step 7: Run, expect FAIL (current code 404s completion too)**

```bash
npm run test:backend -- --testPathPattern harness-report-gen-on-deleted-fl-mi009
```

Expected: FAIL — both calls return 404 before the fix.

### Task 3.4: Implement tolerance

- [ ] **Step 8: Patch the FL-existence guard**

In the `POST /reports` handler, change the FL-existence check to:

```ts
// MI-009: completion reports may arrive after fl_delete (Generator that
// finished before the FL was torn down). Allow them through; emit an event.
const fl = harnessDb.getFeatureList(featureListId);
if (!fl) {
  if (type === 'completion') {
    const deletedFl = db
      .prepare('SELECT id FROM feature_lists WHERE id = ? AND deleted_at IS NOT NULL')
      .get(featureListId);
    if (deletedFl) {
      log.warn('completion report on soft-deleted FL accepted', {
        featureListId,
        sessionId,
      });
      try {
        harnessDb.createEvent({
          featureListId,
          eventType: 'completion_after_delete',
          payload: { sessionId, reportId: id },
        });
      } catch (eventErr) {
        log.warn('failed to record completion_after_delete event', { eventErr });
      }
      // fall through to insert path
    } else {
      return res.status(404).json({ error: 'Feature list not found' });
    }
  } else {
    return res.status(404).json({ error: 'Feature list not found' });
  }
}
```

If `harnessDb.createEvent` is not exported, use the existing event-write code path inline (search for `harness_events` insert in the same file).

If `harness_events` allows soft-deleted FL ids: confirm with a quick read; if FK is enforced, drop the event emission and just log.warn.

- [ ] **Step 9: Re-run test, expect pass**

```bash
npm run test:backend -- --testPathPattern harness-report-gen-on-deleted-fl-mi009
```

Expected: PASS.

- [ ] **Step 10: Run the lock-release test again, ensure still green**

```bash
npm run test:backend -- --testPathPattern harness-fl-delete
```

Expected: PASS.

- [ ] **Step 11: `npm run check`**

```bash
npm run check
```

- [ ] **Step 12: `safe_commit`**

Files: `server/harness/database/harness-db.ts`, `server/harness/routes/harness.ts`, both new test files, `package.json` + `package-lock.json` if supertest was added.

Commit:

```
fix(harness): fl_delete clears item locks + report_gen tolerates deleted FL [MI-009]

- softDeleteFeatureList now NULLs locked_by/locked_at/assigned_session_id
  in the same transaction. Stuck Generators recover without SQL hack.
- POST /harness/reports accepts type='completion' for soft-deleted FLs
  and emits a 'completion_after_delete' event. Evaluations still 404.

Two regression tests pin both behaviours.
```

---

## Task Group 4 (MI-002) — `max_iterations` per-item counting

**Files:**

- Modify: `mcp-server/harness_tools.py` (around lines 2370-2400 — `new_generator` safety valve)
- Create: `mcp-server/tests/__init__.py` (if pytest infra not present)
- Create: `mcp-server/tests/test_new_generator_per_item_cap_mi002.py`
- Modify: `mcp-server/pyproject.toml` (add `[dependency-groups]` or `[project.optional-dependencies]` with pytest)

### Task 4.1: Extract pure-function cap check

The current cap lives inline inside `new_generator`. To make it unit-testable without httpx, refactor: extract a pure function that takes the FL metadata + existing session list and returns `("ok"|"rejected", reason)`.

- [ ] **Step 1: Read the current cap code**

Read `mcp-server/harness_tools.py` lines 2350-2410 (the `new_generator` `safety_valve` block). Note the exact variables used: `feature_list_id`, `assigned_items`, `max_iterations`, the harness-sessions list.

- [ ] **Step 2: Add a top-level helper near other helpers (after `_get_feature_item_data`, ~line 340)**

```python
def _evaluate_generator_cap(
    *,
    feature_list_id: str,
    target_item_id: str | None,
    max_iterations: int,
    item_count: int,
    sessions: list[dict],
) -> tuple[str, str]:
    """Decide whether to admit a new generator.

    Returns ('ok', '') if admitted, ('rejected', reason) otherwise.

    Per-item counting (MI-002 fix):
      - If target_item_id is supplied, count generators whose assigned_items[0]
        equals target_item_id; reject if >= max_iterations.
      - If target_item_id is None (legacy single-FL Generator), count all
        generator sessions in the FL; reject if >= max_iterations.
      - Top-level safety net: reject if total generator count exceeds
        max_iterations * max(item_count, 1) + 10 (prevents runaway loops).
    """
    generators = [s for s in sessions if s.get("role") == "generator"]
    total_count = len(generators)

    # Safety net first — defends against per-item logic bugs.
    safety_cap = max_iterations * max(item_count, 1) + 10
    if total_count >= safety_cap:
        return (
            "rejected",
            f"safety net: total generators ({total_count}) >= "
            f"max_iterations*item_count+10 ({safety_cap}) for FL {feature_list_id}",
        )

    if target_item_id is None:
        # Legacy / unscoped path.
        if total_count >= max_iterations:
            return (
                "rejected",
                f"max_iterations reached ({total_count}/{max_iterations}) for FL {feature_list_id}",
            )
        return ("ok", "")

    # Per-item path.
    def _first_assigned(s: dict) -> str | None:
        items = s.get("assigned_items") or []
        if isinstance(items, list) and items:
            first = items[0]
            return first if isinstance(first, str) else None
        return None

    per_item = sum(1 for s in generators if _first_assigned(s) == target_item_id)
    if per_item >= max_iterations:
        return (
            "rejected",
            f"per-item max_iterations reached ({per_item}/{max_iterations}) "
            f"for item {target_item_id} (FL {feature_list_id})",
        )
    return ("ok", "")
```

### Task 4.2: Pytest infra + failing tests

- [ ] **Step 3: Add pytest to mcp-server deps**

In `mcp-server/pyproject.toml`, append:

```toml
[dependency-groups]
test = [
    "pytest>=8.0",
    "pytest-asyncio>=0.23",
]
```

Run:

```bash
cd mcp-server && uv sync --all-groups
```

Expected: pytest installed in the project venv.

- [ ] **Step 4: Create tests directory and tests**

```python
# mcp-server/tests/__init__.py
```

```python
# mcp-server/tests/test_new_generator_per_item_cap_mi002.py
"""Regression: MI-002 — new_generator max_iterations was an FL-global cap.

22-item FL with default max_iterations=3 hit the cap after 3 generators
even though each generator targeted a different item. This pinned cap
behavior to per-item counting plus a top-level safety net.
"""
from harness_tools import _evaluate_generator_cap


def _gen(item_id: str | None = None) -> dict:
    return {
        "role": "generator",
        "assigned_items": [item_id] if item_id else [],
    }


def test_legacy_path_caps_at_max_iterations():
    sessions = [_gen() for _ in range(3)]
    status, reason = _evaluate_generator_cap(
        feature_list_id="fl-x",
        target_item_id=None,
        max_iterations=3,
        item_count=1,
        sessions=sessions,
    )
    assert status == "rejected"
    assert "max_iterations" in reason


def test_per_item_admits_when_other_items_consumed_cap():
    # 3 generators on item-1 (cap), now request a generator on item-2.
    sessions = [_gen("item-1") for _ in range(3)]
    status, reason = _evaluate_generator_cap(
        feature_list_id="fl-x",
        target_item_id="item-2",
        max_iterations=3,
        item_count=22,
        sessions=sessions,
    )
    assert status == "ok", reason


def test_per_item_rejects_when_target_item_at_cap():
    sessions = [_gen("item-1") for _ in range(3)]
    status, reason = _evaluate_generator_cap(
        feature_list_id="fl-x",
        target_item_id="item-1",
        max_iterations=3,
        item_count=22,
        sessions=sessions,
    )
    assert status == "rejected"
    assert "item-1" in reason


def test_safety_net_triggers_at_max_iterations_x_item_count_plus_10():
    # 22-item FL, max_iterations=3 → safety_cap = 3*22+10 = 76.
    # Any 76th generator is rejected even if spread across items.
    sessions = [_gen(f"item-{i % 22}") for i in range(76)]
    status, reason = _evaluate_generator_cap(
        feature_list_id="fl-x",
        target_item_id="item-3",
        max_iterations=3,
        item_count=22,
        sessions=sessions,
    )
    assert status == "rejected"
    assert "safety net" in reason


def test_single_item_fl_backward_compat():
    sessions = [_gen("item-1") for _ in range(3)]
    status, reason = _evaluate_generator_cap(
        feature_list_id="fl-x",
        target_item_id="item-1",
        max_iterations=3,
        item_count=1,
        sessions=sessions,
    )
    assert status == "rejected"
```

- [ ] **Step 5: Run pytest, expect import error / ModuleNotFound for `_evaluate_generator_cap`**

```bash
cd mcp-server && uv run pytest tests/test_new_generator_per_item_cap_mi002.py -v
```

Expected: FAIL (ImportError: cannot import name '\_evaluate_generator_cap'), assuming Step 2 was not committed yet. If Step 2 is in place, all tests should pass — verify by intentionally setting `safety_cap = max_iterations` and rerun; expect failures; then restore.

### Task 4.3: Wire the helper into `new_generator`

- [ ] **Step 6: Replace the inline cap check**

In `mcp-server/harness_tools.py` `new_generator`, locate the existing `iteration_count = len([s for s in sessions if s.get("role") == "generator"])` block (around lines 2377-2388). Replace with:

```python
# MI-002: per-item cap + top-level safety net.
fl_data = await _get_feature_list_data(feature_list_id)
item_count = len(fl_data.get("items", [])) if fl_data else 0

# Target item: first explicit assigned_item, else None for legacy path.
target_item_id: str | None = None
if assigned_items:
    first = assigned_items[0]
    if isinstance(first, str):
        target_item_id = first

status, reason = _evaluate_generator_cap(
    feature_list_id=feature_list_id,
    target_item_id=target_item_id,
    max_iterations=max_iterations,
    item_count=item_count,
    sessions=sessions,
)
if status == "rejected":
    return f"Error: {reason}. Mark items completed via update_feature() and call fl_validate to finalize, or pass an explicit assigned_items=[item-id] to target a different item."
```

- [ ] **Step 7: Update the `max_iterations` docstring**

In `fl_create` (where the param is described, search `max_iterations` in the docstring), change semantics text to "per-item generator retries (default 3). A top-level safety net additionally caps total generators at `max_iterations * item_count + 10`."

Same edit in `new_generator` docstring if `max_iterations` is mentioned.

- [ ] **Step 8: `uv sync` and re-run pytest**

```bash
cd mcp-server && uv sync && uv run pytest tests/ -v
```

Expected: all PASS.

### Task 4.4: Check + commit

- [ ] **Step 9: `npm run check` at repo root**

```bash
cd /Users/dingfei/Sources/claudecodeui/.worktrees/v2-release-blockers && npm run check
```

Expected: pass (no TS changes, but format/lint may complain about Python files? — only if there's a Python linter wired into `check`; we don't expect that). If lint complains, address.

- [ ] **Step 10: `safe_commit`**

Files: `mcp-server/harness_tools.py`, `mcp-server/tests/__init__.py`, `mcp-server/tests/test_new_generator_per_item_cap_mi002.py`, `mcp-server/pyproject.toml`, `mcp-server/uv.lock`.

Commit:

```
fix(harness): max_iterations is now per-item with safety net [MI-002]

Before: max_iterations was the FL-global generator total cap. A 22-item
FL with default max_iterations=3 rejected its 4th Generator even if
each Generator targeted a different item.

After: per-item counting (max_iterations = retries per item). Top-level
safety net at max_iterations*item_count+10 prevents runaway dispatch.

Pure-function _evaluate_generator_cap is exercised by 5 pytest cases.
Pytest infra added to mcp-server via uv dependency-groups.
```

---

## Task Group 5 (MI-016) — `getDependenciesByFeatureList` UNION

**Files:**

- Modify: `server/harness/database/harness-db.ts:1843-1868`
- Create: `server/__tests__/regressions/harness-get-deps-by-fl-mi016.test.ts`

### Task 5.1: Failing test

- [ ] **Step 1: Author the test**

```ts
// server/__tests__/regressions/harness-get-deps-by-fl-mi016.test.ts
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, it, expect } from '@jest/globals';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
  dbPath: string;
};
process.env.DATABASE_PATH = TEST_DB_PATH;

const { harnessDb } = await import('@server/harness/database/harness-db');

/**
 * Regression: MI-016 — getDependenciesByFeatureList only looked at
 * source/depends_on of type 'feature_item'. FL-level deps were invisible
 * in the UI Dependencies tab. UNION now covers FL-level rows too.
 */
describe('MI-016: getDependenciesByFeatureList covers FL-level deps', () => {
  it('returns FL-level dep when FL is the source', () => {
    const flAId = `fl-a-mi016-${Date.now()}`;
    const flBId = `fl-b-mi016-${Date.now()}`;
    harnessDb.createFeatureList({
      id: flAId,
      sessionId: 'sess',
      projectPath: '/tmp/proj',
      name: 'fl-a-mi016',
      maxIterations: 3,
      features: [],
    });
    harnessDb.createFeatureList({
      id: flBId,
      sessionId: 'sess',
      projectPath: '/tmp/proj',
      name: 'fl-b-mi016',
      maxIterations: 3,
      features: [],
    });
    const depId = `dep-mi016-${Date.now()}`;
    harnessDb.addDependency(depId, 'feature_list', flAId, 'feature_list', flBId, 'notify');

    const depsA = harnessDb.getDependenciesByFeatureList(flAId);
    expect(depsA.length).toBe(1);
    expect(depsA[0].sourceId).toBe(flAId);
    expect(depsA[0].dependsOnId).toBe(flBId);

    const depsB = harnessDb.getDependenciesByFeatureList(flBId);
    expect(depsB.length).toBe(1);
    expect(depsB[0].dependsOnId).toBe(flBId);
  });

  it('returns FL-level deps even when FL has zero items', () => {
    const flAId = `fl-empty-mi016-${Date.now()}`;
    const flBId = `fl-other-mi016-${Date.now()}`;
    harnessDb.createFeatureList({
      id: flAId,
      sessionId: 'sess',
      projectPath: '/tmp/proj',
      name: 'fl-empty-mi016',
      maxIterations: 3,
      features: [],
    });
    harnessDb.createFeatureList({
      id: flBId,
      sessionId: 'sess',
      projectPath: '/tmp/proj',
      name: 'fl-other-mi016',
      maxIterations: 3,
      features: [],
    });
    const depId = `dep-empty-mi016-${Date.now()}`;
    harnessDb.addDependency(depId, 'feature_list', flAId, 'feature_list', flBId, 'notify');
    expect(harnessDb.getDependenciesByFeatureList(flAId).length).toBe(1);
  });

  it('mixes FL-level and item-level deps without duplicates', () => {
    const flAId = `fl-mix-mi016-${Date.now()}`;
    const flBId = `fl-mix-other-mi016-${Date.now()}`;
    harnessDb.createFeatureList({
      id: flAId,
      sessionId: 'sess',
      projectPath: '/tmp/proj',
      name: 'fl-mix-mi016',
      maxIterations: 3,
      features: [{ name: 'a1', acceptanceCriteria: ['a'] }],
    });
    harnessDb.createFeatureList({
      id: flBId,
      sessionId: 'sess',
      projectPath: '/tmp/proj',
      name: 'fl-mix-other-mi016',
      maxIterations: 3,
      features: [{ name: 'b1', acceptanceCriteria: ['a'] }],
    });
    const itemA1 = harnessDb.getFeatureList(flAId)!.items[0];
    const itemB1 = harnessDb.getFeatureList(flBId)!.items[0];

    const itemDepId = `dep-item-mi016-${Date.now()}`;
    harnessDb.addDependency(
      itemDepId,
      'feature_item',
      itemA1.id,
      'feature_item',
      itemB1.id,
      'notify'
    );
    const flDepId = `dep-fl-mi016-${Date.now()}`;
    harnessDb.addDependency(flDepId, 'feature_list', flAId, 'feature_list', flBId, 'notify');

    const deps = harnessDb.getDependenciesByFeatureList(flAId);
    expect(deps.length).toBe(2);
    const ids = new Set(deps.map((d) => d.id));
    expect(ids.size).toBe(2); // no dupes
  });
});
```

- [ ] **Step 2: Run, expect failures on tests 1, 2, 3 (FL-level dep invisible; empty FL early-returns; mix returns only item dep)**

```bash
npm run test:backend -- --testPathPattern harness-get-deps-by-fl-mi016
```

Expected: 3 failures.

### Task 5.2: Implement UNION

- [ ] **Step 3: Rewrite `getDependenciesByFeatureList`**

In `server/harness/database/harness-db.ts:1843-1868`:

```ts
/** Get all dependencies involving items in a feature list OR the FL itself. */
getDependenciesByFeatureList(featureListId: string): HarnessDependency[] {
  // Item IDs for the feature_item-scoped half.
  const itemRows = db
    .prepare('SELECT id FROM feature_items WHERE feature_list_id = ? AND deleted_at IS NULL')
    .all(featureListId) as { id: string }[];
  const itemIds = itemRows.map((r) => r.id);

  const collected = new Map<string, DependencyRow>();

  if (itemIds.length > 0) {
    const placeholders = itemIds.map(() => '?').join(',');
    const itemDeps = db
      .prepare(
        `SELECT * FROM harness_dependencies
         WHERE deleted_at IS NULL
           AND (
             (source_type = 'feature_item' AND source_id IN (${placeholders}))
             OR (depends_on_type = 'feature_item' AND depends_on_id IN (${placeholders}))
           )`
      )
      .all(...itemIds, ...itemIds) as DependencyRow[];
    for (const row of itemDeps) collected.set(row.id, row);
  }

  // FL-scoped half — runs regardless of item count.
  const flDeps = db
    .prepare(
      `SELECT * FROM harness_dependencies
       WHERE deleted_at IS NULL
         AND (
           (source_type = 'feature_list' AND source_id = ?)
           OR (depends_on_type = 'feature_list' AND depends_on_id = ?)
         )`
    )
    .all(featureListId, featureListId) as DependencyRow[];
  for (const row of flDeps) collected.set(row.id, row);

  const merged = Array.from(collected.values()).sort((a, b) =>
    a.created_at.localeCompare(b.created_at)
  );
  return merged.map(toDependency);
},
```

- [ ] **Step 4: Re-run test, expect pass**

```bash
npm run test:backend -- --testPathPattern harness-get-deps-by-fl-mi016
```

Expected: all 3 cases PASS.

- [ ] **Step 5: Run the wider harness suite to be safe**

```bash
npm run test:backend -- --testPathPattern harness-
```

Expected: no regressions.

- [ ] **Step 6: `npm run check`**

```bash
npm run check
```

- [ ] **Step 7: `safe_commit`**

Files: `server/harness/database/harness-db.ts`, `server/__tests__/regressions/harness-get-deps-by-fl-mi016.test.ts`.

Commit:

```
fix(harness): getDependenciesByFeatureList covers FL-level deps [MI-016]

Before: query only scanned source_type/depends_on_type='feature_item';
FL-level add_dep rows were invisible to the UI Dependencies tab. Now
UNIONs item-scoped and FL-scoped queries, dedupes by dep id, sorts by
created_at. Also handles the empty-FL case (zero items but FL-level deps).
```

---

## Cross-cutting end-of-sprint steps

After all 5 groups merge into the driver worktree:

- [ ] **Final 1: Run full backend suite**

```bash
npm run test:backend
```

Expected: green.

- [ ] **Final 2: Run `npm run check`**

```bash
npm run check
```

Expected: green.

- [ ] **Final 3: Run mcp-server pytest**

```bash
cd mcp-server && uv run pytest tests/ -v
```

Expected: 5/5 pass.

- [ ] **Final 4: Write final sprint report**

Create `docs/superpowers/v2-release-blockers-report.md` summarising:

- Per bug: commit sha + regression test path + 1-line "what was fixed".
- `npm run check` output (timestamped, last line "all checks passed").
- Cross-refs to source meta-issues (MI-002/009/010/013/016).

- [ ] **Final 5: `safe_commit` the report**

- [ ] **Final 6: `send_msg` parent**

Report to parent session `app-0abdcaa1-f8ef-4372-bf66-af3f8e0926a2` (project `/Users/dingfei/Sources/claudecodeui/.worktrees/pge-v2-upgrade`) summarising:

- Branch `feature/v2-release-blockers` is ready
- 5 commits + 1 report commit on top of be7d2eb1
- `npm run check` green, all regression tests green
- Awaiting user merge decision

---

## Self-review checklist (Planner ran)

1. **Spec coverage** — every MI in the spec maps to a Task Group; nothing dropped.
2. **Placeholders** — none ("TBD", "similar to N", etc. searched).
3. **Type/method consistency** — `dispatchAutoForResolvedFeatureList`, `_evaluate_generator_cap`, lock-clear UPDATE column names checked against actual source.
4. **Independence verified** — Groups 2/3/5 all touch `harness-db.ts` but in disjoint line ranges (1752-1765, 1843-1868, 1958-2012). Cherry-pick conflicts unlikely; if any arise, the manual rebase is mechanical.
5. **TDD discipline** — every group writes test → fail → implement → pass before commit.
6. **Test framework** — backend uses Jest (matches existing `harness-*.test.ts`); mcp-server adds pytest via uv dependency-groups (new infra, contained).
