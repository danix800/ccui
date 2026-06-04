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

### Research Task R-1: Transport for TodoWrite upsert — Backend interception vs frontend POST ✅ DECIDED

**Decision (2026-06-04):** **Backend interception in `server/claude-sdk/message-loop.ts`.**

**Rationale:**

- Headless / scheduler / pure-script-spawned sessions still produce TodoWrite frames in their JSONL stream but have no UI in the loop. Front-end POST would silently drop those — losing exactly the kind of "ad-hoc cross-session task" that the unified Task Layer is supposed to capture.
- `message-loop.ts` is already the chokepoint where every Claude SDK stream message is appended to JSONL (see `sessionEntryCache.appendFromStream` call ~line 621) AND where response metrics are recorded (`responseMetricsDb.record` ~line 272). Adding one more side-effect there mirrors an existing pattern.
- Zero new HTTP surface, zero new client plumbing.

**Considerations baked into Tasks 1.4 + 1.5:**

- Partial streaming frames may arrive with `status` missing — reuse the same tolerance pattern as commit `e25b67bd` (default to `'pending'`).
- Upsert errors MUST NOT break the message-loop — wrap in try/catch + `log.warn`, then continue.
- `session_id` and `project_path` are already in scope in `message-loop.ts` as `options.appSessionId` and `options.cwd` respectively.

**Implication for Task 1.3 (REST route):** still implementable, but **deferred** — see Task 1.3 header. Not blocking S0 acceptance.

### Research Task R-2: Unified Task Service — pure TS service vs SQL VIEW ✅ DECIDED

**Decision (2026-06-04):** **TS service** (matches the plan's default + user preference for service-layer wrapping).

**Verification:**

- `server/harness/database/harness-db.ts` line 1 imports `db` from `@server/database/connection` — `feature_items` shares the same `better-sqlite3` instance as `session_tasks` and `job_runs` (scheduler table is named `job_runs`, not `scheduler.job_runs`). All three tables in one connection ⇒ SQL VIEW is **technically viable**.
- Going with TS service anyway because:
  1. Status enums are heterogeneous across sources (`feature_items.status` free-text TEXT, `job_runs.status` constrained to `running/completed/failed/skipped`, `session_tasks.status` constrained to 4 values) — status mapping in a typed TS function is more maintainable than CASE WHEN inside a VIEW.
  2. `feature_items.created_at`/`updated_at` are DATETIME-formatted strings; `session_tasks.created_at` is INTEGER ms; `job_runs.created_at` is DATETIME string. Time-coercion in TS is easier to reason about than `strftime` arithmetic mixed with raw ms arithmetic across a VIEW.
  3. Future shapes (caching, fan-out queries to multiple DBs if harness ever splits, filtering by session→app-session join) stay in code where they belong.

### Research Task R-3: Confirm `feature_items.status` value set ✅ DECIDED

**Verification (2026-06-04):** `sqlite3 server/database/auth.db "SELECT DISTINCT status FROM feature_items;"` returns: `pending`. Schema CHECK is absent (declared as plain `TEXT DEFAULT 'pending'`), but the codebase only ever writes `pending`, `in_progress`, `completed`. **No `failed`.** Mapper treats `pending|in_progress|completed` as identity and any other value as defensive `'abandoned'`.

`job_runs.status` CHECK enforces `running|completed|failed|skipped`. Mapper translates: `running→in_progress`, `completed→completed`, `failed→failed`, `skipped→abandoned`.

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

## Task 1.3: REST route `POST /api/internal/session-tasks/upsert` — ⚠️ DEFERRED (post-S0)

> **Status:** Deferred out of S0 scope per R-1 decision. The backend interception in Task 1.4 covers the live write path. This REST endpoint is **only** valuable as (a) a manual debug entry-point (curl in dev shell) and (b) a future 3rd-party SDK hook (e.g. external orchestrators writing tasks directly into CCUI without going through Claude).
>
> **Do NOT implement during the S0 sprint.** Skip straight to Task 1.4. Revisit this task only if a concrete consumer materializes.
>
> The original spec/implementation outline is preserved below for the deferred follow-up.

**Files (deferred):**

- Create: `server/routes/internal/session-tasks.ts`
- Modify: `server/routes/internal/index.ts` (mount the new router)
- Test: `server/__tests__/regressions/session-tasks-route.test.ts`

**Transport decision (from R-1):** Backend interception is the live path; this REST route is deferred and only needed for manual debug / 3rd-party SDK use cases.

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

## Task 1.4: Backend message-loop interception + DAO upsert

**Files:**

- Create: `server/services/todo-write-recorder.ts` — small pure helper: parse a Claude SDK frame, detect `tool_use` with `name === 'TodoWrite'`, normalize `input.todos`, hand off to `sessionTasksDb.upsertFrame`. Keeps the hook surface in `message-loop.ts` to a single function call.
- Modify: `server/claude-sdk/message-loop.ts` — insert one call right after the existing `sessionEntryCache.appendFromStream({...})` block (currently lines ~621-629).
- Test: `server/__tests__/services/todo-write-recorder.test.ts` (unit) — covers parse / normalize / no-op branches without booting the real loop.

### Why this location

`message-loop.ts` is the single chokepoint where:

1. Every Claude SDK stream message passes through (assistant / user / tool_use / tool_result frames alike).
2. The frame has already been validated and is about to be persisted to JSONL via `sessionEntryCache.appendFromStream`.
3. `options.appSessionId` (the persistent session_id) and `options.cwd` (the project path) are already in lexical scope (the appendFromStream call literally uses both).
4. `responseMetricsDb.record` already runs as a sibling side-effect (~line 272), so adding one more best-effort write follows the established pattern.

Calling order: append to JSONL **first**, then attempt upsert. If upsert throws, the JSONL is already safe.

### Context safety

- `options.appSessionId` is the stable session id (string). Always present in this code path.
- `options.cwd` is the absolute project path passed by the WS/HTTP caller. Already used by the surrounding code as `project_path` synonym; pass through verbatim.
- If either is missing (defensive), the recorder no-ops and emits a `log.warn`. Never throws.

- [ ] **Step 1: Write the failing unit test for the recorder helper**

Create `server/__tests__/services/todo-write-recorder.test.ts`:

```typescript
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { recordTodoWriteIfPresent } from '@server/services/todo-write-recorder';
import { sessionTasksDb } from '@server/database/session-tasks';

vi.mock('@server/database/session-tasks', () => ({
  sessionTasksDb: { upsertFrame: vi.fn() },
}));

function mkToolUseFrame(name: string, input: unknown, id = 'tu_1') {
  return {
    type: 'assistant',
    message: {
      role: 'assistant',
      content: [{ type: 'tool_use', id, name, input }],
    },
  };
}

describe('recordTodoWriteIfPresent', () => {
  beforeEach(() => vi.mocked(sessionTasksDb.upsertFrame).mockReset());

  it('forwards TodoWrite frames to upsertFrame', () => {
    recordTodoWriteIfPresent(
      mkToolUseFrame('TodoWrite', {
        todos: [
          { content: 'a', status: 'pending', activeForm: 'doing a' },
          { content: 'b', status: 'in_progress', activeForm: 'doing b' },
        ],
      }),
      'sess-1',
      '/proj/x'
    );
    expect(sessionTasksDb.upsertFrame).toHaveBeenCalledOnce();
    const arg = vi.mocked(sessionTasksDb.upsertFrame).mock.calls[0][0];
    expect(arg.session_id).toBe('sess-1');
    expect(arg.project_path).toBe('/proj/x');
    expect(arg.items).toHaveLength(2);
    expect(arg.items[0].ordinal).toBe(0);
    expect(arg.items[1].ordinal).toBe(1);
    // frame_id is derived from the tool_use id for idempotency
    expect(arg.frame_id).toBe('tu_1');
  });

  it('tolerates partial frames missing status (defaults to pending)', () => {
    recordTodoWriteIfPresent(
      mkToolUseFrame('TodoWrite', {
        todos: [{ content: 'partial', activeForm: 'doing partial' }], // no status
      }),
      'sess-1',
      '/proj/x'
    );
    const arg = vi.mocked(sessionTasksDb.upsertFrame).mock.calls[0][0];
    expect(arg.items[0].status).toBe('pending');
  });

  it('ignores non-TodoWrite tool_use frames', () => {
    recordTodoWriteIfPresent(mkToolUseFrame('Bash', { command: 'ls' }), 's', '/p');
    expect(sessionTasksDb.upsertFrame).not.toHaveBeenCalled();
  });

  it('ignores user / system / text-only assistant frames', () => {
    recordTodoWriteIfPresent({ type: 'user', message: { role: 'user', content: 'hi' } }, 's', '/p');
    recordTodoWriteIfPresent(
      {
        type: 'assistant',
        message: { role: 'assistant', content: [{ type: 'text', text: 'hi' }] },
      },
      's',
      '/p'
    );
    expect(sessionTasksDb.upsertFrame).not.toHaveBeenCalled();
  });

  it('swallows malformed input.todos shape without throwing', () => {
    expect(() =>
      recordTodoWriteIfPresent(mkToolUseFrame('TodoWrite', { not_todos: 'wat' }), 's', '/p')
    ).not.toThrow();
    expect(sessionTasksDb.upsertFrame).not.toHaveBeenCalled();
  });

  it('no-ops when session_id or project_path is missing', () => {
    recordTodoWriteIfPresent(
      mkToolUseFrame('TodoWrite', { todos: [{ content: 'x', status: 'pending', activeForm: '' }] }),
      '',
      '/p'
    );
    recordTodoWriteIfPresent(
      mkToolUseFrame('TodoWrite', { todos: [{ content: 'x', status: 'pending', activeForm: '' }] }),
      's',
      ''
    );
    expect(sessionTasksDb.upsertFrame).not.toHaveBeenCalled();
  });

  it('catches DAO throws and never re-throws (best-effort)', () => {
    vi.mocked(sessionTasksDb.upsertFrame).mockImplementationOnce(() => {
      throw new Error('db gone');
    });
    expect(() =>
      recordTodoWriteIfPresent(
        mkToolUseFrame('TodoWrite', {
          todos: [{ content: 'x', status: 'pending', activeForm: '' }],
        }),
        's',
        '/p'
      )
    ).not.toThrow();
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

```bash
npx vitest run server/__tests__/services/todo-write-recorder.test.ts
```

Expected: FAIL — module `@server/services/todo-write-recorder` not found.

- [ ] **Step 3: Implement the recorder helper**

```typescript
// server/services/todo-write-recorder.ts
import { sessionTasksDb } from '@server/database/session-tasks';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

interface ToolUseBlock {
  type: string;
  id?: string;
  name?: string;
  input?: { todos?: unknown };
}

interface AssistantLikeFrame {
  type?: string;
  message?: { content?: ToolUseBlock[] };
}

interface IncomingTodo {
  content?: string;
  status?: 'pending' | 'in_progress' | 'completed';
  activeForm?: string;
}

function normalizeStatus(s: unknown): 'pending' | 'in_progress' | 'completed' {
  // Mirror commit e25b67bd: partial streaming frames may arrive without status.
  if (s === 'in_progress' || s === 'completed' || s === 'pending') return s;
  return 'pending';
}

/**
 * If the frame is an `assistant` message containing a `tool_use` block named
 * `TodoWrite`, forward its todos to `sessionTasksDb.upsertFrame`.
 *
 * Best-effort: never throws. Errors are logged at warn level and swallowed so
 * the message-loop continues to deliver the frame to the client.
 */
export function recordTodoWriteIfPresent(
  frame: unknown,
  sessionId: string,
  projectPath: string
): void {
  if (!sessionId || !projectPath) {
    log.warn('recordTodoWriteIfPresent: missing session_id or project_path', {
      sessionId,
      projectPath,
    });
    return;
  }
  const f = frame as AssistantLikeFrame;
  if (f?.type !== 'assistant') return;
  const blocks = f.message?.content;
  if (!Array.isArray(blocks)) return;

  for (const block of blocks) {
    if (block?.type !== 'tool_use' || block.name !== 'TodoWrite') continue;
    const todos = block.input?.todos;
    if (!Array.isArray(todos)) {
      log.debug('TodoWrite frame had non-array todos; skipping', { sessionId });
      continue;
    }
    const items = (todos as IncomingTodo[]).map((t, idx) => ({
      ordinal: idx,
      content: typeof t.content === 'string' ? t.content : '',
      active_form: typeof t.activeForm === 'string' ? t.activeForm : undefined,
      status: normalizeStatus(t.status),
    }));
    try {
      sessionTasksDb.upsertFrame({
        session_id: sessionId,
        project_path: projectPath,
        frame_id: block.id ?? `tu_${Date.now()}`, // tool_use id is stable per frame
        items,
      });
    } catch (err) {
      // CRITICAL: never let DB failures break the message-loop.
      log.warn('upsertFrame failed (continuing message-loop)', {
        err,
        sessionId,
        frame_id: block.id,
      });
    }
  }
}
```

- [ ] **Step 4: Run unit tests, expect PASS**

```bash
npx vitest run server/__tests__/services/todo-write-recorder.test.ts
```

- [ ] **Step 5: Wire into `server/claude-sdk/message-loop.ts`**

Read the file's import block first (around line 1-50) to match style. Add:

```typescript
import { recordTodoWriteIfPresent } from '@server/services/todo-write-recorder';
```

Then immediately AFTER the `sessionEntryCache.appendFromStream({...})` call (currently lines ~621-629 — locate by searching for `appendFromStream`), insert:

```typescript
// S0: capture TodoWrite items into session_tasks (best-effort, never blocks stream).
if (currentSessionId && options.cwd) {
  recordTodoWriteIfPresent(msg, options.appSessionId, options.cwd);
}
```

Note: `options.appSessionId` is the persistent app-session id (the `session_tasks.session_id` column); `currentSessionId` is the Claude-SDK turn-scoped id, which is the same as `options.appSessionId` for most cases but the guard above keeps the same shape as the surrounding `appendFromStream` block.

- [ ] **Step 6: Run typecheck + targeted vitest**

```bash
npm run typecheck
npx vitest run server/__tests__/services/todo-write-recorder.test.ts
```

Both PASS expected.

- [ ] **Step 7: Commit**

```bash
git add server/services/todo-write-recorder.ts \
        server/claude-sdk/message-loop.ts \
        server/__tests__/services/todo-write-recorder.test.ts
git commit -m "feat(tasks): persist TodoWrite via message-loop interception (S0)"
```

## Task 1.5: Phase 1 end-to-end regression test (message-loop interception path)

**Files:**

- Test: `server/__tests__/regressions/session-tasks-message-loop-s0.test.ts`

**Scope (per R-1 decision):** This test guards the **live write path** — TodoWrite frames flowing through `server/claude-sdk/message-loop.ts`. The deferred REST route (Task 1.3) is **not** under test in S0.

The three regression scenarios this test must cover (locked-in from the S0 architecture switch):

1. **Happy path** — feeding a complete assistant `tool_use` frame with `name === 'TodoWrite'` into `recordTodoWriteIfPresent` causes the expected `session_tasks` rows to appear (state + ordering + status).
2. **Error isolation** — if the DAO (`sessionTasksDb.upsertFrame`) throws, `recordTodoWriteIfPresent` swallows the error (no rethrow) so that the surrounding message-loop iteration is never aborted. A `log.warn` must be emitted.
3. **Idempotency** — invoking `recordTodoWriteIfPresent` twice with the **same `frame_id` (`block.id`)** and the same items produces exactly the same DB state (no duplicate rows, no `created_at`/`completed_at` flapping).

- [ ] **Step 1: Write the regression test**

```typescript
// server/__tests__/regressions/session-tasks-message-loop-s0.test.ts
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import { recordTodoWriteIfPresent } from '@server/services/todo-write-recorder';
import { sessionTasksDb, __setDbForTests } from '@server/database/session-tasks';
import { runMigrations } from '@server/database/migrate';

const SESSION_ID = 'sess-s0-regression';
const PROJECT_PATH = '/tmp/ccui-s0-regression';

function makeTodoWriteFrame(
  blockId: string,
  todos: Array<{ content: string; status: string; activeForm?: string }>
) {
  return {
    type: 'assistant',
    message: {
      content: [{ type: 'tool_use', id: blockId, name: 'TodoWrite', input: { todos } }],
    },
  };
}

describe('S0 regression: TodoWrite via message-loop interception', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db); // applies init.sql incl. session_tasks
    __setDbForTests(db); // DAO singleton points at in-memory db
  });

  afterEach(() => {
    db.close();
    vi.restoreAllMocks();
  });

  it('happy path: complete TodoWrite frame produces session_tasks rows', () => {
    const frame = makeTodoWriteFrame('tu_001', [
      { content: 'Write spec', status: 'completed', activeForm: 'Writing spec' },
      { content: 'Write plan', status: 'in_progress', activeForm: 'Writing plan' },
      { content: 'Ship S0', status: 'pending', activeForm: 'Shipping S0' },
    ]);

    recordTodoWriteIfPresent(frame, SESSION_ID, PROJECT_PATH);

    const rows = sessionTasksDb.listBySession(SESSION_ID);
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.status)).toEqual(['completed', 'in_progress', 'pending']);
    expect(rows.map((r) => r.ordinal)).toEqual([0, 1, 2]);
    expect(rows.every((r) => r.source === 'todowrite')).toBe(true);
    expect(rows.every((r) => r.project_path === PROJECT_PATH)).toBe(true);
  });

  it('error isolation: DAO throw does not abort recordTodoWriteIfPresent', () => {
    const spy = vi.spyOn(sessionTasksDb, 'upsertFrame').mockImplementation(() => {
      throw new Error('simulated DAO failure');
    });

    const frame = makeTodoWriteFrame('tu_err', [
      { content: 'Boom', status: 'pending', activeForm: 'Booming' },
    ]);

    // Must NOT throw — message-loop must be allowed to continue.
    expect(() => recordTodoWriteIfPresent(frame, SESSION_ID, PROJECT_PATH)).not.toThrow();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('idempotency: replaying the same frame_id leaves DB unchanged', () => {
    const frame = makeTodoWriteFrame('tu_idem', [
      { content: 'A', status: 'pending', activeForm: 'Doing A' },
      { content: 'B', status: 'in_progress', activeForm: 'Doing B' },
    ]);

    recordTodoWriteIfPresent(frame, SESSION_ID, PROJECT_PATH);
    const firstSnapshot = sessionTasksDb.listBySession(SESSION_ID).map((r) => ({
      id: r.id,
      status: r.status,
      ordinal: r.ordinal,
      created_at: r.created_at,
    }));

    recordTodoWriteIfPresent(frame, SESSION_ID, PROJECT_PATH); // replay

    const secondSnapshot = sessionTasksDb.listBySession(SESSION_ID).map((r) => ({
      id: r.id,
      status: r.status,
      ordinal: r.ordinal,
      created_at: r.created_at,
    }));

    expect(secondSnapshot).toEqual(firstSnapshot);
    // No duplicates introduced.
    expect(secondSnapshot).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run the regression test**

Run: `npx vitest run server/__tests__/regressions/session-tasks-message-loop-s0.test.ts`
Expected: 3 passing — happy path, error isolation, idempotency.

- [ ] **Step 3: Manual smoke (real message-loop)**

In dev, start a normal session, ask Claude to run TodoWrite with 2–3 items, then check the database:

```bash
sqlite3 server/database/auth.db \
  "SELECT id, ordinal, status, content FROM session_tasks WHERE session_id='<your-app-session-id>' ORDER BY ordinal;"
```

Expected: rows match the TodoWrite list. Then ask Claude to update one item's status; re-query and verify the same `id` row's `status` flipped (no new row appeared).

- [ ] **Step 4: Commit**

```bash
git add server/__tests__/regressions/session-tasks-message-loop-s0.test.ts
git commit -m "test(s0): regression for TodoWrite message-loop interception"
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

**Aggregation decision (from R-2):** **TS service** (see R-2 decision above).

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
