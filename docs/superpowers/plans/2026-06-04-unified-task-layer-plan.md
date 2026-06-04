# Unified Task Layer (S0 / S1 / S2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build CCUI's first cross-session / cross-PGE-boundary unified Task entity (TodoWrite persistence + read-only aggregated view + opt-in LLM ad-hoc extractor) to serve as the data substrate for the upcoming Conductor (S3-S6).

**Architecture:** Three independently shippable phases. Phase 1 (S0) persists TodoWrite frames into a new `session_tasks` table via a simple HTTP POST from the existing frame handler. Phase 2 (S1) adds a read-only service that UNION-ALLs three sources (`feature_items` + `session_tasks` + `scheduler.job_runs`) at query time (no materialized view), exposed via REST + MCP. Phase 3 (S2) adds an opt-in archaeology pass that uses haiku to extract ad-hoc tasks from sessions that have no TodoWrite frames; gated by feature flag + lookback window + throttle.

**Tech Stack:** TypeScript / Node.js + Express (backend) · better-sqlite3 (DB) · React (frontend) · Python FastMCP (MCP server) · `@anthropic-ai/sdk` with prompt caching (S2 only) · Jest (tests)

**Spec:** [docs/superpowers/specs/2026-06-04-unified-task-layer-design.md](../specs/2026-06-04-unified-task-layer-design.md)
**Roadmap:** [docs/superpowers/specs/2026-06-04-conductor-and-task-layer-roadmap.md](../specs/2026-06-04-conductor-and-task-layer-roadmap.md)
**Worktree:** `feature/conductor-roadmap-spec`

---

## Spec ↔ Code Reconciliations (read before coding)

Exploration of the worktree turned up three places where the spec wording does not match the code as-is. Carry these adjustments into the tasks below:

| Spec said                                                            | Reality                                                                                                                                                                                                                                              | Plan adjustment                                                                                                                                    |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Use `archaeology_progress` table for extractor idempotency           | Actual table is `extraction_progress`, defined in runtime migration inside `server/database/connection.ts`, accessed via `extractionProgressDb` in `server/database/knowledge.ts`                                                                    | S2 tasks reuse `extraction_progress` with a new `pass` column (default `'knowledge'`, new value `'task'`) to keep the two passes' cursors separate |
| `feature_items.status` includes `'failed'` (mapped to `'abandoned'`) | Only `pending` / `in_progress` / `completed` exist in schema                                                                                                                                                                                         | Drop the `failed→abandoned` mapping branch; treat any non-listed status as `'abandoned'` defensively but don't pretend `'failed'` exists in PGE    |
| TodoWrite frame handler is in `src/components/TodoList.tsx`          | `TodoList.tsx` is presentational only; the frame arrives in `src/components/ToolInputRenderers.tsx` (`renderTodoWriteInput`) and is passed down. The actual hook point is at the renderer level, before the data flows to the presentation component | S0 frontend task hooks `ToolInputRenderers.tsx`, not `TodoList.tsx`                                                                                |

---

## Pre-flight Research Tasks (do these first; output decisions inline in the plan)

These research tasks resolve open design questions before any code is written. Each one writes a decision back into this plan file (replace the `<DECISION TBD>` placeholder in the affected task with the chosen approach + 1-2 sentence rationale).

### Research Task R-1: Transport for TodoWrite upsert — WebSocket vs REST

**Why this matters:** TodoWrite frames stream rapidly during a session. A naive REST POST per frame may produce 10-20 requests/sec under heavy use. WebSocket would piggyback on the existing session WS connection.

- [ ] **Step 1: Grep existing WebSocket usage**

Run: search `src/utils/websocket` and `server/websocket*` to confirm if the frontend already has a session-scoped WS connection in scope when `ToolInputRenderers.tsx` runs. If yes, what API does it expose for sending arbitrary frames?

- [ ] **Step 2: Estimate frame rate**

Open a real session, set `localStorage.setItem('ccui-log-level', 'debug')`, trigger TodoWrite-heavy work, and count frames/sec in DevTools network panel.

- [ ] **Step 3: Make the call**

If WS is already plumbed AND average rate > 2 frames/sec under realistic load → **WebSocket**. Otherwise → **REST POST** (simpler, no new plumbing, frame coalescing on server side via the sha1 stable-id trick already handles dupes).

Default if uncertain: **REST POST** (the spec's payload shape already assumes REST; flip to WS only with evidence).

Record decision in Task 1.3 below where `<TRANSPORT-DECISION>` appears.

### Research Task R-2: Unified Task Service — pure TS service vs SQL VIEW

**Why this matters:** A SQL `CREATE VIEW unified_tasks AS SELECT ... UNION ALL ...` is one DDL line; a TS service is more flexible but every consumer pays the marshaling cost.

- [ ] **Step 1: Check if cross-DB joins are needed**

`feature_items` lives in the harness DB connection; `session_tasks` will live in the main `auth.db`; `scheduler.job_runs` is in `auth.db` too. Is `feature_items` actually in a separate sqlite file, or attached?

Check: `server/harness/database/harness-db.ts` — see if it's a separate `better-sqlite3` instance or uses the same connection as `server/database/connection.ts`.

- [ ] **Step 2: Make the call**

- If all three tables are in the **same DB connection** → SQL VIEW is viable and faster.
- If `feature_items` lives in a **separate DB file** → must use TS service (cannot UNION across DB instances cheanly).

Default if uncertain: **TS service**. It also gives us a clean place for status mapping logic (the `feature_items` no-`failed` reconciliation) that would otherwise need CASE WHEN expressions.

Record decision in Task 2.1 below where `<AGGREGATION-DECISION>` appears.

### Research Task R-3: Confirm `feature_items.status` value set

- [ ] **Step 1: Run** `sqlite3 server/database/auth.db "SELECT DISTINCT status FROM feature_items;"` against a populated dev DB (or grep enum definitions in `server/harness/database/harness-db.ts`).

- [ ] **Step 2: Document** the actual value set in Task 2.2 to confirm the `UnifiedTask.status` mapping is exhaustive. If you find any unexpected value (e.g. `'skipped'`), add a defensive `default → 'abandoned'` arm to the mapper.

---

# Phase 1 — S0: TodoWrite Persistence

**Phase goal:** Every TodoWrite frame from any active session lands in `session_tasks` and survives server restart.

**Phase acceptance:**

- DB row appears on frame
- Same todo's status flips update the row (not insert new)
- `GET /api/tasks?session_id=X` returns the list after restart

## Task 1.1: Add `session_tasks` table (schema + runtime migration)

**Files:**

- Modify: `server/database/init.sql` (canonical schema for fresh DBs)
- Modify: `server/database/connection.ts` (runtime migration block — find the `extraction_progress` migration around line ~100 and add `session_tasks` migration in the same style)

- [ ] **Step 1: Append DDL to `init.sql`**

Append the following block at the end of `server/database/init.sql`:

```sql
-- Unified Task Layer S0: TodoWrite-sourced tasks (also used by S2 archaeology extractor)
CREATE TABLE IF NOT EXISTS session_tasks (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL,
  project_path    TEXT NOT NULL,
  source          TEXT NOT NULL CHECK (source IN ('todowrite','archaeology','manual')),
  external_ref    TEXT,
  content         TEXT NOT NULL,
  active_form     TEXT,
  status          TEXT NOT NULL CHECK (status IN ('pending','in_progress','completed','abandoned')),
  parent_task_id  TEXT,
  feature_item_id TEXT,
  ordinal         INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000),
  updated_at      INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000),
  completed_at    INTEGER,
  FOREIGN KEY (parent_task_id) REFERENCES session_tasks(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_session_tasks_session_id ON session_tasks(session_id);
CREATE INDEX IF NOT EXISTS idx_session_tasks_status ON session_tasks(status);
CREATE INDEX IF NOT EXISTS idx_session_tasks_source_session ON session_tasks(source, session_id);
```

Note: `unixepoch() * 1000` from the spec was rewritten as `CAST(strftime('%s','now') AS INTEGER) * 1000` for compatibility with older sqlite builds bundled with `better-sqlite3`. If the project's sqlite supports `unixepoch()`, you may use the spec form.

- [ ] **Step 2: Add the same `CREATE TABLE` + indexes as a runtime migration in `connection.ts`**

Find the existing `extraction_progress` migration block and add an analogous block for `session_tasks` immediately after it. Wrap in a try/catch that logs (using `createLogger` from `@server/utils/logger`) so an existing-table error is non-fatal.

- [ ] **Step 3: Restart dev server and verify**

```bash
npm run dev:stop && npm run dev:start
sqlite3 server/database/auth.db ".schema session_tasks"
```

Expected: the CREATE TABLE and three indexes are printed.

- [ ] **Step 4: Commit**

```bash
git add server/database/init.sql server/database/connection.ts
git commit -m "feat(db): add session_tasks table for unified task layer S0"
```

## Task 1.2: Repository module `session-tasks-db.ts`

**Files:**

- Create: `server/database/session-tasks.ts`
- Test: `server/__tests__/regressions/session-tasks-upsert.test.ts`

- [ ] **Step 1: Write failing test for `upsertFrame` and `listBySession`**

Create `server/__tests__/regressions/session-tasks-upsert.test.ts`:

```typescript
import { describe, it, expect, beforeEach } from '@jest/globals';
import fs from 'node:fs';
import path from 'node:path';

const STATE_FILE = path.join(__dirname, '..', '..', '..', '.test-server-state.json');
const { dbPath: TEST_DB_PATH } = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
process.env.DATABASE_PATH = TEST_DB_PATH;

const { sessionTasksDb } = await import('@server/database/session-tasks');
const { db } = await import('@server/database/connection');

describe('session_tasks upsert (S0)', () => {
  const SESSION = 'test-session-s0-upsert';
  beforeEach(() => db.prepare('DELETE FROM session_tasks WHERE session_id = ?').run(SESSION));

  it('inserts one row per item on first frame', () => {
    sessionTasksDb.upsertFrame({
      session_id: SESSION,
      project_path: '/x',
      frame_id: 'frame-1',
      items: [
        { ordinal: 0, content: 'Do A', active_form: 'Doing A', status: 'pending' },
        { ordinal: 1, content: 'Do B', active_form: 'Doing B', status: 'pending' },
      ],
    });
    const rows = sessionTasksDb.listBySession(SESSION);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.content).sort()).toEqual(['Do A', 'Do B']);
  });

  it('updates same row when same item re-frames with new status (stable id)', () => {
    sessionTasksDb.upsertFrame({
      session_id: SESSION,
      project_path: '/x',
      frame_id: 'frame-1',
      items: [{ ordinal: 0, content: 'Do A', status: 'pending' }],
    });
    const idBefore = sessionTasksDb.listBySession(SESSION)[0].id;
    sessionTasksDb.upsertFrame({
      session_id: SESSION,
      project_path: '/x',
      frame_id: 'frame-2',
      items: [{ ordinal: 0, content: 'Do A', status: 'completed' }],
    });
    const after = sessionTasksDb.listBySession(SESSION);
    expect(after).toHaveLength(1);
    expect(after[0].id).toBe(idBefore);
    expect(after[0].status).toBe('completed');
    expect(after[0].completed_at).not.toBeNull();
  });

  it('removes tasks that disappeared from a later frame (replace semantics)', () => {
    sessionTasksDb.upsertFrame({
      session_id: SESSION,
      project_path: '/x',
      frame_id: 'f1',
      items: [
        { ordinal: 0, content: 'A', status: 'pending' },
        { ordinal: 1, content: 'B', status: 'pending' },
      ],
    });
    sessionTasksDb.upsertFrame({
      session_id: SESSION,
      project_path: '/x',
      frame_id: 'f2',
      items: [{ ordinal: 0, content: 'A', status: 'completed' }],
    });
    const after = sessionTasksDb.listBySession(SESSION);
    expect(after).toHaveLength(1);
    expect(after[0].content).toBe('A');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest server/__tests__/regressions/session-tasks-upsert.test.ts`
Expected: FAIL with "Cannot find module '@server/database/session-tasks'".

- [ ] **Step 3: Implement `session-tasks.ts`**

Create `server/database/session-tasks.ts`:

```typescript
import { createHash } from 'node:crypto';
import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'abandoned';
export type TaskSource = 'todowrite' | 'archaeology' | 'manual';

export interface SessionTaskRow {
  id: string;
  session_id: string;
  project_path: string;
  source: TaskSource;
  external_ref: string | null;
  content: string;
  active_form: string | null;
  status: TaskStatus;
  parent_task_id: string | null;
  feature_item_id: string | null;
  ordinal: number;
  created_at: number;
  updated_at: number;
  completed_at: number | null;
}

interface UpsertItem {
  ordinal: number;
  content: string;
  active_form?: string;
  status: 'pending' | 'in_progress' | 'completed';
}
interface UpsertFrameArgs {
  session_id: string;
  project_path: string;
  frame_id: string;
  items: UpsertItem[];
}

// Stable id: hash of (session_id, ordinal, content). Same todo, same id across frames.
function stableId(session_id: string, ordinal: number, content: string): string {
  return createHash('sha1')
    .update(`${session_id}|${ordinal}|${content}`)
    .digest('hex')
    .slice(0, 24);
}

export const sessionTasksDb = {
  upsertFrame(args: UpsertFrameArgs): void {
    const { session_id, project_path, frame_id, items } = args;
    log.debug('upsertFrame', { session_id, frame_id, itemCount: items.length });
    const now = Date.now();

    const tx = db.transaction(() => {
      // Delete todowrite rows for this session that are not in the new frame (replace semantics)
      const keepIds = new Set(items.map((it) => stableId(session_id, it.ordinal, it.content)));
      const existing = db
        .prepare(`SELECT id FROM session_tasks WHERE session_id = ? AND source = 'todowrite'`)
        .all(session_id) as { id: string }[];
      for (const row of existing) {
        if (!keepIds.has(row.id)) {
          db.prepare('DELETE FROM session_tasks WHERE id = ?').run(row.id);
        }
      }
      // Upsert each item
      const upsert = db.prepare(`
        INSERT INTO session_tasks (id, session_id, project_path, source, external_ref, content, active_form, status, ordinal, created_at, updated_at, completed_at)
        VALUES (@id, @session_id, @project_path, 'todowrite', @external_ref, @content, @active_form, @status, @ordinal, @now, @now, @completed_at)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          active_form = excluded.active_form,
          ordinal = excluded.ordinal,
          external_ref = excluded.external_ref,
          updated_at = excluded.updated_at,
          completed_at = CASE WHEN excluded.status = 'completed' AND session_tasks.completed_at IS NULL THEN excluded.updated_at ELSE session_tasks.completed_at END
      `);
      for (const it of items) {
        upsert.run({
          id: stableId(session_id, it.ordinal, it.content),
          session_id,
          project_path,
          external_ref: frame_id,
          content: it.content,
          active_form: it.active_form ?? null,
          status: it.status,
          ordinal: it.ordinal,
          now,
          completed_at: it.status === 'completed' ? now : null,
        });
      }
    });
    tx();
  },

  listBySession(session_id: string): SessionTaskRow[] {
    return db
      .prepare('SELECT * FROM session_tasks WHERE session_id = ? ORDER BY ordinal ASC')
      .all(session_id) as SessionTaskRow[];
  },
};
```

- [ ] **Step 4: Run tests, confirm green**

Run: `npx jest server/__tests__/regressions/session-tasks-upsert.test.ts`
Expected: 3 passing.

- [ ] **Step 5: Commit**

```bash
git add server/database/session-tasks.ts server/__tests__/regressions/session-tasks-upsert.test.ts
git commit -m "feat(db): session-tasks repository with stable-id upsert (S0)"
```

## Task 1.3: REST route `POST /api/internal/session-tasks/upsert`

**Files:**

- Create: `server/routes/internal/session-tasks.ts`
- Modify: `server/routes/internal/index.ts` (mount the new router)
- Test: `server/__tests__/regressions/session-tasks-route.test.ts`

**Transport decision (from R-1):** `<TRANSPORT-DECISION>` — fill in after R-1. If WebSocket, swap this task for a WS-handler task that calls `sessionTasksDb.upsertFrame` directly; route below assumes REST.

- [ ] **Step 1: Write the failing route test**

```typescript
import { describe, it, expect } from '@jest/globals';
import request from 'supertest';
// ... boot the same test app harness other route tests use (look at server/__tests__/regressions/*-route.test.ts for the pattern)
```

(Pattern: mirror an existing route test under `server/__tests__/regressions/` — use `supertest` against the express app factory.)

The test asserts: POST with valid payload → 200 + DB row appears.

- [ ] **Step 2: Implement the route**

Create `server/routes/internal/session-tasks.ts`:

```typescript
import express, { type Request, type Response, Router } from 'express';
import { sessionTasksDb } from '@server/database/session-tasks';
import { createLogger } from '@server/utils/logger';
import { localhostOnly } from '@server/middleware/localhost-only'; // mirror sessions.ts import path

const log = createLogger(import.meta.url);

export function createSessionTasksRouter(): Router {
  const router = express.Router();

  router.post(
    '/session-tasks/upsert',
    localhostOnly,
    express.json(),
    (req: Request, res: Response) => {
      const { session_id, project_path, frame_id, items } = req.body ?? {};
      if (!session_id || !project_path || !frame_id || !Array.isArray(items)) {
        return res
          .status(400)
          .json({ error: 'session_id, project_path, frame_id, items required' });
      }
      try {
        sessionTasksDb.upsertFrame({ session_id, project_path, frame_id, items });
        return res.status(200).json({ ok: true, count: items.length });
      } catch (err) {
        log.error('upsertFrame failed', { err, session_id, frame_id });
        return res.status(500).json({ error: 'upsert failed' });
      }
    }
  );

  return router;
}
```

- [ ] **Step 3: Mount it in `server/routes/internal/index.ts`**

Add an import and a `router.use('/', createSessionTasksRouter())` line next to the existing sub-routers.

- [ ] **Step 4: Run tests + restart dev server, smoke test with curl**

```bash
curl -X POST http://localhost:5174/api/internal/session-tasks/upsert \
  -H 'content-type: application/json' \
  -d '{"session_id":"smoke","project_path":"/x","frame_id":"f1","items":[{"ordinal":0,"content":"Hi","status":"pending"}]}'
```

Expected: `{"ok":true,"count":1}`.

- [ ] **Step 5: Commit**

```bash
git add server/routes/internal/session-tasks.ts server/routes/internal/index.ts server/__tests__/regressions/session-tasks-route.test.ts
git commit -m "feat(api): POST /api/internal/session-tasks/upsert (S0)"
```

## Task 1.4: Wire frontend frame handler to POST upsert

**Files:**

- Modify: `src/components/ToolInputRenderers.tsx` (the `renderTodoWriteInput` function — the actual frame entry, NOT `TodoList.tsx` which is presentational)
- Create: `src/hooks/useSessionTaskUpsert.ts` (small client hook to encapsulate the POST + frame_id generation + degraded-mode logic)

- [ ] **Step 1: Create the hook**

```typescript
// src/hooks/useSessionTaskUpsert.ts
import { useCallback, useRef } from 'react';
import { createLogger } from '@/utils/logger';

const log = createLogger('useSessionTaskUpsert');

interface FrameItem {
  ordinal: number;
  content: string;
  active_form?: string;
  status: 'pending' | 'in_progress' | 'completed';
}

export function useSessionTaskUpsert(session_id: string, project_path: string) {
  // dedupe identical frames: hash of last payload
  const lastHash = useRef<string>('');

  return useCallback(
    async (items: FrameItem[]) => {
      if (!session_id || !project_path || items.length === 0) return;
      const hash = JSON.stringify(items.map((i) => [i.ordinal, i.content, i.status]));
      if (hash === lastHash.current) return;
      lastHash.current = hash;
      const frame_id = crypto.randomUUID();
      try {
        await fetch('/api/internal/session-tasks/upsert', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ session_id, project_path, frame_id, items }),
        });
      } catch (err) {
        // degraded mode — UI continues to work even if persistence fails
        log.warn('upsert failed (degraded mode)', { err, session_id });
      }
    },
    [session_id, project_path]
  );
}
```

- [ ] **Step 2: Call the hook from `renderTodoWriteInput` in `ToolInputRenderers.tsx`**

Open `src/components/ToolInputRenderers.tsx`, locate `renderTodoWriteInput` (around the top of the file based on exploration), and add the hook call. Note: if the renderer is a function (not a component), you may need to either (a) convert it to a small component wrapping `<TodoList>` so hooks can be used, or (b) thread `session_id`/`project_path` from the calling component and POST eagerly there.

Implementation guidance: prefer (a) — make a `<TodoWriteFrame items={...} sessionId=... projectPath=... />` component that internally uses the hook, then renders `<TodoList>`. Replace the JSX returned by `renderTodoWriteInput` with this wrapper. Verify the parent `MessageComponent.tsx` already has `session_id`/`project_path` in scope.

- [ ] **Step 3: Manual smoke**

Restart dev server. Open a session in the browser. Trigger a TodoWrite (ask Claude to use TodoWrite). Check `sqlite3 server/database/auth.db "SELECT * FROM session_tasks ORDER BY updated_at DESC LIMIT 5;"`.

Expected: new rows appear with `source='todowrite'`.

- [ ] **Step 4: Verify `npm run check` passes (lint forbids raw `console.*`)**

Run: `npm run check`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/ToolInputRenderers.tsx src/hooks/useSessionTaskUpsert.ts
git commit -m "feat(ui): persist TodoWrite frames to session_tasks (S0)"
```

## Task 1.5: Phase 1 end-to-end regression test

**Files:**

- Test: `server/__tests__/regressions/session-tasks-e2e-s0.test.ts`

- [ ] **Step 1: Write the e2e test**

Boot the test app, POST 3 frames (initial, mutation, deletion) via supertest, then assert that `GET /api/internal/session-tasks/upsert` produces the expected state and that restarting the in-test DB connection still reads the rows back.

- [ ] **Step 2: Run, commit**

```bash
npx jest server/__tests__/regressions/session-tasks-e2e-s0.test.ts
git add server/__tests__/regressions/session-tasks-e2e-s0.test.ts
git commit -m "test(s0): e2e regression for TodoWrite persistence"
```

---

# Phase 2 — S1: Unified Task Service

**Phase goal:** Single query returns tasks from all three sources (`feature_items` + `session_tasks` + `scheduler.job_runs`), reachable via REST and MCP.

**Phase acceptance:**

- Same query returns rows from all 3 sources
- MCP tool `tasks_query` callable from existing master / sub-Planner session
- PGE session + chat session tasks appear in same response

## Task 2.1: Define `UnifiedTask` types + service skeleton

**Files:**

- Create: `server/services/unified-task-service.ts`
- Test: `server/__tests__/regressions/unified-task-service.test.ts`

**Aggregation decision (from R-2):** `<AGGREGATION-DECISION>` — fill in after R-2. Tasks below assume the **TS service** path; if R-2 chooses VIEW, replace Task 2.2 with a single migration adding the view + a thin query wrapper.

- [ ] **Step 1: Write failing tests (skeleton)**

Define test cases that fail until the methods exist:

1. `listAll({})` returns empty array on empty DB
2. `getBySession('non-existent')` returns []
3. `getByFeatureList('non-existent')` returns []

- [ ] **Step 2: Create the file with types and stubs**

```typescript
// server/services/unified-task-service.ts
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export type UnifiedOrigin = 'pge' | 'session' | 'scheduled';
export type UnifiedStatus = 'pending' | 'in_progress' | 'completed' | 'abandoned' | 'failed';

export interface UnifiedTask {
  origin: UnifiedOrigin;
  id: string;
  session_id: string | null;
  project_path: string;
  content: string;
  status: UnifiedStatus;
  source_table: 'feature_items' | 'session_tasks' | 'scheduler_job_runs';
  created_at: number;
  updated_at: number;
  raw_ref: { table: string; pk: string };
}

export interface ListFilters {
  project_path?: string;
  status?: UnifiedStatus;
  since?: number; // ms timestamp
  limit?: number;
  offset?: number;
}

export const unifiedTaskService = {
  async listAll(_filters: ListFilters): Promise<UnifiedTask[]> {
    return [];
  },
  async getBySession(_session_id: string): Promise<UnifiedTask[]> {
    return [];
  },
  async getByFeatureList(_fl_id: string): Promise<UnifiedTask[]> {
    return [];
  },
};
```

- [ ] **Step 3: Run tests (should pass since stubs return [])**

Run: `npx jest server/__tests__/regressions/unified-task-service.test.ts`
Expected: 3 passing on empty DB.

- [ ] **Step 4: Commit**

```bash
git add server/services/unified-task-service.ts server/__tests__/regressions/unified-task-service.test.ts
git commit -m "feat(services): scaffold unified-task-service with UnifiedTask type (S1)"
```

## Task 2.2: Implement three-source aggregation

**Files:**

- Modify: `server/services/unified-task-service.ts`
- Modify: `server/__tests__/regressions/unified-task-service.test.ts` (extend with 3-source fixture test)

- [ ] **Step 1: Extend the test to seed all three sources**

Insert directly via `db.prepare(...)`:

- One row into `feature_items` (use real harness DDL)
- One row into `session_tasks` (source='todowrite')
- One row into `scheduler.job_runs` (status='running')

Assert: `unifiedTaskService.listAll({})` returns 3 rows with the right `origin` and `status` for each.

Status mapping per the reconciliation:

```typescript
function mapFeatureItemStatus(s: string): UnifiedStatus {
  // Per R-3 confirmation: feature_items uses pending|in_progress|completed only
  if (s === 'pending' || s === 'in_progress' || s === 'completed') return s;
  return 'abandoned'; // defensive default for any future values
}
function mapJobRunStatus(s: string): UnifiedStatus {
  switch (s) {
    case 'queued':
      return 'pending';
    case 'running':
      return 'in_progress';
    case 'completed':
    case 'succeeded':
      return 'completed';
    case 'failed':
      return 'failed';
    default:
      return 'abandoned';
  }
}
```

- [ ] **Step 2: Implement `listAll` with three SELECTs + in-memory merge**

```typescript
async listAll(filters: ListFilters): Promise<UnifiedTask[]> {
  const projectFilter = filters.project_path ? 'AND project_path = ?' : '';
  const sinceFilter = filters.since ? 'AND updated_at >= ?' : '';
  // ... build params, execute three queries, map each into UnifiedTask, concat, sort by updated_at DESC, slice limit/offset
}
```

(Engineer fills in concrete query strings using the column names confirmed in R-3. Status filter is applied **after** mapping since each source has different raw enum.)

- [ ] **Step 3: Implement `getBySession` and `getByFeatureList`**

`getBySession`: query `session_tasks` + `feature_items WHERE assigned_session_id = ?` (or whatever the harness column is) and concat.

`getByFeatureList`: query `feature_items WHERE feature_list_id = ?`; optionally also `session_tasks WHERE feature_item_id IN (...)`.

- [ ] **Step 4: Run tests, fix until green**

Run: `npx jest server/__tests__/regressions/unified-task-service.test.ts`
Expected: all passing.

- [ ] **Step 5: Commit**

```bash
git add server/services/unified-task-service.ts server/__tests__/regressions/unified-task-service.test.ts
git commit -m "feat(services): three-source aggregation in unified-task-service (S1)"
```

## Task 2.3: REST endpoint `GET /api/tasks`

**Files:**

- Create: `server/routes/tasks.ts`
- Modify: `server/index.ts` (or wherever non-internal API routers are mounted; mirror an existing route like `/api/projects`)
- Test: `server/__tests__/regressions/tasks-route.test.ts`

- [ ] **Step 1: Write failing route test (returns merged rows)**
- [ ] **Step 2: Implement the route — calls `unifiedTaskService.listAll(req.query as ListFilters)`**
- [ ] **Step 3: Wire it into the express app at `/api/tasks`**
- [ ] **Step 4: Smoke test:** `curl 'http://localhost:5174/api/tasks?status=in_progress'`
- [ ] **Step 5: Commit:** `feat(api): GET /api/tasks aggregating three sources (S1)`

## Task 2.4: MCP tool `tasks_query`

**Files:**

- Modify: `mcp-server/` — add a new tool file (e.g. `mcp-server/task_tools.py`) mirroring the `harness_tools.py` style
- Modify: wherever `register_harness_tools` is called (likely `mcp-server/server.py` or similar) to also register the new tools

- [ ] **Step 1: Add `task_tools.py`**

```python
# mcp-server/task_tools.py
from typing import Optional, Any
import httpx

def get_tools(claude_code_ui_url: str, get_headers, log) -> dict:

    async def tasks_query(
        project_path: Optional[str] = None,
        status: Optional[str] = None,
        session_id: Optional[str] = None,
        since: Optional[int] = None,
        limit: int = 50,
        offset: int = 0,
    ) -> str:
        """Query the unified task list across PGE feature_items, TodoWrite session_tasks, and scheduler job_runs.
        Returns JSON array of UnifiedTask records."""
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        if project_path: params["project_path"] = project_path
        if status: params["status"] = status
        if since: params["since"] = since
        url = f"{claude_code_ui_url}/api/tasks"
        if session_id:
            url = f"{claude_code_ui_url}/api/tasks/by-session/{session_id}"  # add this REST sub-route in 2.3 too
        async with httpx.AsyncClient() as client:
            r = await client.get(url, params=params, headers=get_headers())
            r.raise_for_status()
            return r.text

    return {"tasks_query": tasks_query}

def register_task_tools(mcp, claude_code_ui_url: str, get_headers, log):
    tools = get_tools(claude_code_ui_url, get_headers, log)
    for fn in tools.values():
        mcp.tool()(fn)
```

- [ ] **Step 2: Wire registration**

Find the file that calls `register_harness_tools(...)` and add a parallel `register_task_tools(...)` call right after it.

- [ ] **Step 3: Restart dev server, list MCP tools, confirm `tasks_query` is visible**

From any active session, call the MCP tool list (depends on harness shape — easiest: open the MCP server logs after restart and grep for "tasks_query").

- [ ] **Step 4: Commit:** `feat(mcp): tasks_query tool exposing unified-task-service (S1)`

## Task 2.5: Phase 2 regression test (cross-source query)

**Files:**

- Test: `server/__tests__/regressions/unified-tasks-cross-source-s1.test.ts`

- [ ] **Step 1: Write a test that seeds a PGE Planner session with feature_items + a chat session with TodoWrite frames + a one_shot scheduler job_run, then asserts `unifiedTaskService.listAll({})` returns all three with correct origins.**
- [ ] **Step 2: Run, commit:** `test(s1): cross-source unified task aggregation regression`

---

# Phase 3 — S2: LLM Task Extractor (opt-in)

**Phase goal:** When `extractor_enabled=true`, archaeology produces ad-hoc tasks for sessions that lack TodoWrite frames; respects lookback window, throttle, and existing TodoWrite presence.

**Phase acceptance:**

- Flag OFF: archaeology unchanged
- Flag ON + ad-hoc session: extracts ≥1 reasonable task
- Lookback window enforced
- 30-min throttle enforced
- Idempotency via `extraction_progress`

## Task 3.1: Feature-flag + config plumbing

**Files:**

- Modify: `server/utils/knowledge-config.ts` (existing config home; add a parallel `taskExtractorConfig`)
- Test: `server/__tests__/regressions/task-extractor-config.test.ts`

- [ ] **Step 1: Add config schema with the three knobs**

```typescript
export interface TaskExtractorConfig {
  enabled: boolean; // default false
  lookback_days: number; // default 14, hard cap 30
  max_sessions_per_tick: number; // default 20, hard cap 100
}

export function getTaskExtractorConfig(): TaskExtractorConfig {
  // read from same backing store as knowledge-config (file/env/db — match existing pattern)
  // clamp to hard caps before returning
}
```

- [ ] **Step 2: Test defaults + clamping**

Test that `enabled` defaults to `false`, `lookback_days` defaults to 14, and setting `lookback_days=60` clamps to 30.

- [ ] **Step 3: Commit:** `feat(config): task extractor config (enabled/lookback/max) (S2)`

## Task 3.2: Extractor module (pure function, no archaeology hook yet)

**Files:**

- Create: `server/jobs/task-extraction.ts` (mirroring `server/jobs/knowledge-extraction.ts`)
- Test: `server/__tests__/regressions/task-extraction-pure.test.ts`

- [ ] **Step 1: Write failing test that mocks the Anthropic client and asserts**

(a) given a sample message tail, the extractor returns parsed tasks
(b) confidence < 0.6 items are dropped
(c) tasks already in `existing_tasks` are not re-emitted
(d) invalid JSON output is caught (warning log, no throw)

- [ ] **Step 2: Implement the extractor**

```typescript
// server/jobs/task-extraction.ts
import Anthropic from '@anthropic-ai/sdk';
import { createLogger } from '@server/utils/logger';
import { sessionTasksDb } from '@server/database/session-tasks';

const log = createLogger(import.meta.url);

const SYSTEM_PROMPT = `...`; // full prompt from spec Appendix A, cached
const FEW_SHOT = `...`; // examples block, also cached

export interface ExtractedTask {
  content: string;
  active_form: string;
  status: 'pending' | 'in_progress' | 'completed' | 'abandoned';
  ordinal: number;
  confidence: number;
}

export async function extractTasksFromSession(args: {
  session_id: string;
  project_path: string;
  message_tail: string; // pre-formatted tail (last 30 msgs)
  existing_tasks_json: string; // serialized array
  anthropic: Anthropic; // injectable for testing
}): Promise<ExtractedTask[]> {
  // Build messages with cache_control on system + few-shot
  // model: 'claude-haiku-4-5'
  // parse JSON, validate, filter confidence >= 0.6
  // on parse failure: log warning, return []
}
```

The full prompt body is copied verbatim from the spec Appendix A. Mark `cache_control: { type: 'ephemeral' }` on the system block and the few-shot user block per the spec's "实现注记".

- [ ] **Step 3: Run tests, green**
- [ ] **Step 4: Commit:** `feat(jobs): task-extraction pure function with prompt caching (S2)`

## Task 3.3: Throttle + lookback + scope guards

**Files:**

- Modify: `server/database/knowledge.ts` (extend `extractionProgressDb` to support a `pass` column distinguishing knowledge vs task cursors — OR add a new tiny table `task_extraction_runs(session_id, last_run_at)` if extending is risky)
- Modify: `server/database/connection.ts` (migration to add `pass` column if going that route)
- Modify: `server/jobs/task-extraction.ts`
- Test: `server/__tests__/regressions/task-extraction-throttle.test.ts`

- [ ] **Step 1: Decide between `pass` column on `extraction_progress` vs new table**

Default: **add `pass` column** (`ALTER TABLE extraction_progress ADD COLUMN pass TEXT NOT NULL DEFAULT 'knowledge'`). Cheaper, keeps cursor logic uniform. If the column already exists from a future migration, no-op.

- [ ] **Step 2: Write failing test for throttle**

Same session, two calls within 30 min → second call returns early without invoking Anthropic.

- [ ] **Step 3: Write failing test for lookback**

Configure `lookback_days = 7`. Seed two sessions with `updated_at` 5 days ago and 14 days ago. Call `runTaskExtractionTick()` (the wrapper that picks sessions). Only the 5-day-old session should be processed.

- [ ] **Step 4: Implement `runTaskExtractionTick(now: number)` that**:
  - reads config
  - if `enabled=false`, returns immediately
  - queries up to `max_sessions_per_tick` sessions where `updated_at >= now - lookback_days*86400000` AND no `session_tasks` rows with `source='todowrite'`
  - for each, checks `extraction_progress` last_run_at; skip if < 30 min ago
  - calls `extractTasksFromSession(...)`, writes results via `sessionTasksDb.insertExtracted(...)` (new method that writes `source='archaeology'` — add to repo)
  - updates `extraction_progress`

- [ ] **Step 5: Run, commit:** `feat(jobs): task-extraction throttle + lookback + scope guards (S2)`

## Task 3.4: Hook into archaeology pipeline as opt-in pass

**Files:**

- Modify: `server/routes/internal/archaeology.ts` (find the pending-sessions trigger that calls `autoExtractSessionKnowledge` — add a parallel call to `runTaskExtractionTick`)
- Test: `server/__tests__/regressions/archaeology-task-pass-optin.test.ts`

- [ ] **Step 1: Failing test asserting that with `enabled=false`, no Anthropic calls happen and no `session_tasks` rows with `source='archaeology'` appear after running the archaeology trigger.**
- [ ] **Step 2: Add the conditional call in the archaeology route handler**
- [ ] **Step 3: Failing test asserting that with `enabled=true` + an ad-hoc session, ≥1 task row is created with `source='archaeology'`**
- [ ] **Step 4: Implement (single conditional branch)**
- [ ] **Step 5: Commit:** `feat(archaeology): opt-in task extraction pass (S2)`

## Task 3.5: Post-merge enablement verification

This task is run **after** merging to main (or any time you want to validate S2 works end-to-end with a real model). It's not a code task — it's an explicit acceptance step the spec requires.

- [ ] **Step 1: Enable the flag**

Set `task_extractor.enabled = true` via whatever mechanism `getTaskExtractorConfig` reads (env, settings UI, or config file).

- [ ] **Step 2: Pick an ad-hoc chat session with no TodoWrite frames**

Find one via:

```bash
sqlite3 server/database/auth.db "SELECT s.session_id FROM sessions s LEFT JOIN session_tasks st ON st.session_id = s.session_id AND st.source='todowrite' WHERE st.id IS NULL AND s.updated_at >= strftime('%s','now')*1000 - 7*86400000 LIMIT 5;"
```

- [ ] **Step 3: Trigger archaeology for that session**

(Hit whatever endpoint or wait for the scheduled tick.)

- [ ] **Step 4: Verify**

```bash
sqlite3 server/database/auth.db "SELECT content, status, confidence FROM session_tasks WHERE session_id='<chosen>' AND source='archaeology';"
```

Expected: ≥1 row. Open the original session in CCUI and confirm each extracted task is a real action you (or the assistant) actually took.

- [ ] **Step 5: Disable the flag again until rollout is approved**

## Task 3.6: Phase 3 regression test (mocked LLM, e2e)

**Files:**

- Test: `server/__tests__/regressions/task-extraction-e2e-s2.test.ts`

- [ ] **Step 1: Mock Anthropic SDK to return a canned valid JSON response**
- [ ] **Step 2: Seed an ad-hoc session, enable flag, trigger tick, assert DB state matches**
- [ ] **Step 3: Toggle flag off, trigger again, assert no new rows**
- [ ] **Step 4: Set `lookback_days=7`, run tick, assert old sessions untouched**
- [ ] **Step 5: Commit:** `test(s2): e2e task extractor with mocked Anthropic`

---

# Phase Wrap-up

After all three phases pass `npm run check` and `npx jest`, verify the spec's section-7 acceptance boxes are all green by re-reading the spec and ticking them in [the spec file](../specs/2026-06-04-unified-task-layer-design.md) if the project uses spec-side checkbox tracking.

Then offer the merge decision to the user — **do not merge unilaterally** (per CLAUDE.md merge approval rule).

---

# Self-Review Notes

After drafting this plan, I verified against the spec:

- **Spec coverage**: S0/S1/S2 each have phase, all `### 7. 验收标准` items map to a task (1.5 covers S0 acceptance, 2.5 covers S1, 3.5+3.6 cover S2 including the lookback acceptance added in commit `52948870`).
- **Reconciliations**: three pre-flight items documented at the top so engineers don't get blocked by spec/code mismatch.
- **Research tasks**: R-1 (WS vs REST), R-2 (TS service vs SQL VIEW), R-3 (status enum confirmation) are first-class tasks, not buried in prose.
- **Regression tests**: every phase has a dedicated `*-regressions/*.test.ts` task.
- **MCP tool registration**: Task 2.4 explicitly covers the register call site.
- **Opt-in verification**: Task 3.5 is the human-in-the-loop acceptance per the spec's "人类阅读 3+ session" requirement.

Type consistency: `UnifiedTask`, `TaskStatus`, `TaskSource`, `UpsertFrameArgs` are defined once and reused across tasks. The `SessionTaskRow` repo type and the `UnifiedTask` service type are deliberately separate (one is a raw DB row, the other is a domain projection).
