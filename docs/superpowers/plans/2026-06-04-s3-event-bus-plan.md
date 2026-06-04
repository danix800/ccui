# S3 Event Bus Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an append-only event bus over `events` table + in-process EventEmitter so future Conductor (S5) and Stuck-Signals (S4) consumers can subscribe to events from 6 existing sources with sub-second latency, cursor-based backfill, and 90-day retention.

**Architecture:** New `events` table is written synchronously inside each source's existing write path (after-write hook). `emitEvent(...)` INSERTs the row, returns it, then the caller fires `bus.emit('event', row)` after the surrounding transaction commits. `subscribe(...)` first runs a SQL `SELECT id > cursor` backfill, then attaches an EventEmitter listener for live delivery. HTTP `GET /api/events` exposes the table for debug. A daily `setInterval` job deletes rows older than 90 days.

**Tech Stack:** TypeScript / Node.js / Express / better-sqlite3 / jest (ESM with `jest.unstable_mockModule`). Reuses existing `@server/database/connection`, `@server/middleware/auth`, `@server/utils/logger`.

**Spec:** `docs/superpowers/specs/2026-06-04-s3-event-bus-design.md`

---

## Spec-vs-Code Inconsistencies Found While Planning

These are reported back to parent; the plan compensates inline.

1. **Spec §6 says `master-messages.ts` has `updateStatus`** — actual API is three separate functions: `markProcessing`, `markHandled`, `dismissMessage` (`server/database/master-messages.ts:144-178`). Plan wraps all three in Task 2.4.
2. **Spec §8.2 mentions `schedulerDb.upsertJob` + `handler:` field** — the real scheduler (`server/database/scheduler.ts:78-134`) uses `createJob` with required `prompt` / `project_path` and has no `handler` dispatcher. Spec §8.2 already provides the fallback ("cleanup uses setInterval, decided at plan time"). Plan adopts setInterval (Task 3.3).
3. **Spec §6 row for `tasks`** says the hook is in `recordTodoWriteIfPresent` after `upsertFrame` — confirmed at `server/services/todo-write-recorder.ts:49-88`. We need the before/after status diff which `upsertFrame` does not return today; Task 2.3 reads the prior frame inline.

---

## File Structure

**Create:**

- `server/services/event-bus/types.ts` — `EventSource`, `EventRow`, `NewEvent`, `SubscribeOptions`, `Subscription`
- `server/services/event-bus/bus.ts` — singleton `EventEmitter`
- `server/services/event-bus/emit.ts` — `emitEvent(input): EventRow`
- `server/services/event-bus/subscribe.ts` — `subscribe(options, onEvent): Subscription`
- `server/services/event-bus/cleanup.ts` — `runEventCleanup(days): { deleted }` + `startEventCleanupInterval()`
- `server/services/event-bus/index.ts` — re-exports public API
- `server/services/event-bus/__tests__/emit.test.ts`
- `server/services/event-bus/__tests__/subscribe.test.ts`
- `server/services/event-bus/__tests__/concurrent.test.ts`
- `server/services/event-bus/__tests__/cleanup.test.ts`
- `server/routes/events.ts` — `GET /api/events`
- `server/__tests__/regressions/event-bus-harness-double-write.test.ts`
- `server/__tests__/regressions/event-bus-scheduler-job-lifecycle.test.ts`
- `server/__tests__/regressions/event-bus-tasks-status-transition.test.ts`
- `server/__tests__/regressions/event-bus-messages-double-write.test.ts`
- `server/__tests__/regressions/event-bus-session-lifecycle.test.ts`
- `server/__tests__/regressions/event-bus-feature-status-changed.test.ts`
- `server/__tests__/regressions/event-bus-cleanup.test.ts`

**Modify:**

- `server/database/init.sql` — append `events` table DDL + indexes
- `server/database/connection.ts` — runtime migration block for `events` (try/catch `CREATE TABLE IF NOT EXISTS`)
- `server/harness/database/harness-db.ts` — hook in `createEvent` (~line 1611) and `updateFeature` (~line 1059)
- `server/services/scheduler.ts` — hook around `createJobRun` / `updateJobRun` call sites (~lines 172, 179, 245, 249)
- `server/database/master-messages.ts` — hook in `createMessage` / `markProcessing` / `markHandled` / `dismissMessage`
- `server/services/todo-write-recorder.ts` — hook in `recordTodoWriteIfPresent` after `upsertFrame`
- `server/services/session-orchestrator.ts` — hook in session create path
- `server/claude-sdk/core.ts` — hook in `abortClaudeSDKSession` (~line 784)
- `server/claude-sdk/message-loop.ts` — hook in `handleQueryCompletion` (~line 857)
- `server/index/api-routes.ts` — mount `/api/events` with `authenticateToken`
- `server/index.ts` — call `startEventCleanupInterval()` once on boot

---

## Parallelism

- **Phase 1 (Tasks 1.1 → 1.6)**: strictly sequential. Each builds on the previous.
- **Phase 2 (Tasks 2.1 → 2.6)**: the six source hooks (2.1 harness, 2.2 scheduler, 2.3 tasks, 2.4 messages, 2.5 session lifecycle, 2.6 feature_item) are **independent** and may be parallelized once Phase 1 lands. Each touches a different file and ships with its own regression test.
- **Phase 3 (Tasks 3.1 → 3.4)**: 3.1 (HTTP route) and 3.2 (HTTP route mount) are sequential. 3.3 (cleanup) is independent of HTTP and can be parallel with 3.1/3.2. 3.4 (smoke) is the final gate.

---

## Risks & Mitigations

| Risk                                                                                               | Mitigation                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `emitEvent` accidentally placed inside an outer source transaction → callback sees uncommitted row | Hooks are placed AFTER the source's `INSERT`/`UPDATE` returns, never inside `db.transaction(...)`. Tests assert the event row's `id` exists in the DB before any subscriber callback runs. |
| Hook order on `updateFeature` reads stale status (already updated by then)                         | Task 2.6 reads prior status BEFORE the UPDATE and emits AFTER, comparing the two.                                                                                                          |
| Slow subscriber blocks source write                                                                | Subscribe SDK wraps each callback in try/catch + `log.error`. Spec §7.4 explicit: callbacks must be fast; no internal queue in S3.                                                         |
| Runtime migration fails silently and `events` table never created                                  | Migration wrapped in try/catch with `log.error` (not warn) on unknown errors; the unit test `emit.test.ts` will fail loudly on a fresh DB if DDL is broken.                                |
| Cleanup `setInterval` lost on restart, table grows unbounded                                       | `startEventCleanupInterval()` is called unconditionally on server boot; also runs once immediately on startup so test windows catch it.                                                    |
| 6-hook parallel work merges with conflicting imports                                               | Each hook file gets a single `import { emitEvent } from '@server/services/event-bus'` line; resolve by re-importing if conflict.                                                           |

---

# Phase 1 — Foundation: table, emit, subscribe, SDK tests

## Task 1.1: Types module

**Files:**

- Create: `server/services/event-bus/types.ts`

- [ ] **Step 1: Write the types file**

```ts
// server/services/event-bus/types.ts
export type EventSource =
  | 'harness'
  | 'scheduler'
  | 'tasks'
  | 'messages'
  | 'session'
  | 'feature_item';

export const EVENT_SOURCES: readonly EventSource[] = [
  'harness',
  'scheduler',
  'tasks',
  'messages',
  'session',
  'feature_item',
] as const;

export interface EventRow {
  id: number;
  source: EventSource;
  event_type: string;
  session_id: string | null;
  project_path: string | null;
  source_pk: string | null;
  payload: unknown;
  created_at: number;
}

export interface NewEvent {
  source: EventSource;
  event_type: string;
  session_id?: string | null;
  project_path?: string | null;
  source_pk?: string | null;
  payload?: unknown;
}

export interface SubscribeOptions {
  sources?: EventSource[];
  sessionId?: string;
  projectPath?: string;
  since?: number;
  signal?: AbortSignal;
}

export interface Subscription {
  unsubscribe(): void;
  readonly cursor: number;
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add server/services/event-bus/types.ts
git commit -m "feat(event-bus): public types (S3 Task 1.1)"
```

---

## Task 1.2: Table DDL + runtime migration

**Files:**

- Modify: `server/database/init.sql` (append at end)
- Modify: `server/database/connection.ts` (add migration block after existing connect logic)

- [ ] **Step 1: Append DDL to `init.sql`**

Append to the end of `server/database/init.sql`:

```sql
-- ── S3 Event Bus ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  source       TEXT    NOT NULL CHECK (source IN (
                  'harness','scheduler','tasks','messages','session','feature_item'
                )),
  event_type   TEXT    NOT NULL,
  session_id   TEXT,
  project_path TEXT,
  source_pk    TEXT,
  payload      TEXT,
  created_at   INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000)
);
CREATE INDEX IF NOT EXISTS idx_events_id_source  ON events(id, source);
CREATE INDEX IF NOT EXISTS idx_events_session    ON events(session_id, id);
CREATE INDEX IF NOT EXISTS idx_events_project    ON events(project_path, id);
CREATE INDEX IF NOT EXISTS idx_events_created_at ON events(created_at);
```

- [ ] **Step 2: Add runtime migration to `connection.ts`**

After the existing `db = new Database(DB_PATH)` and FTS5 detection logic, before the file's first `export`, add:

```ts
// ── S3 Event Bus runtime migration (idempotent) ─────────────────────────
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      source       TEXT    NOT NULL CHECK (source IN (
                      'harness','scheduler','tasks','messages','session','feature_item'
                    )),
      event_type   TEXT    NOT NULL,
      session_id   TEXT,
      project_path TEXT,
      source_pk    TEXT,
      payload      TEXT,
      created_at   INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000)
    );
    CREATE INDEX IF NOT EXISTS idx_events_id_source  ON events(id, source);
    CREATE INDEX IF NOT EXISTS idx_events_session    ON events(session_id, id);
    CREATE INDEX IF NOT EXISTS idx_events_project    ON events(project_path, id);
    CREATE INDEX IF NOT EXISTS idx_events_created_at ON events(created_at);
  `);
  log.info('migration: ensured events table + indexes');
} catch (err) {
  log.error('migration: failed to ensure events table', { err: err as Error });
  throw err;
}
```

- [ ] **Step 3: Boot the dev server in worktree to confirm table exists**

Run: `npm run dev:status` to confirm a server is running. If yes, stop with `npm run dev:stop && npm run dev:start`. If you do NOT have a dev server running for this worktree yet, run `npm run dev:start`.

⚠️ NEVER touch the main project's dev server — only this worktree's.

Then verify:

```bash
sqlite3 server/database/auth.db ".schema events"
```

Expected: prints the `CREATE TABLE events` DDL.

- [ ] **Step 4: Commit**

```bash
git add server/database/init.sql server/database/connection.ts
git commit -m "feat(event-bus): events table DDL + idempotent migration (S3 Task 1.2)"
```

---

## Task 1.3: Singleton EventEmitter

**Files:**

- Create: `server/services/event-bus/bus.ts`

- [ ] **Step 1: Write `bus.ts`**

```ts
// server/services/event-bus/bus.ts
import { EventEmitter } from 'node:events';

import type { EventRow } from './types';

class EventBus extends EventEmitter {
  // Avoid the default 10-listener warning; many consumers may subscribe.
  constructor() {
    super();
    this.setMaxListeners(0);
  }
}

export const bus = new EventBus();

export type EventListener = (row: EventRow) => void | Promise<void>;
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add server/services/event-bus/bus.ts
git commit -m "feat(event-bus): singleton EventEmitter (S3 Task 1.3)"
```

---

## Task 1.4: `emitEvent` (TDD)

**Files:**

- Create: `server/services/event-bus/emit.ts`
- Create: `server/services/event-bus/__tests__/emit.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// server/services/event-bus/__tests__/emit.test.ts
import { db } from '@server/database/connection';
import { bus } from '../bus';
import { emitEvent } from '../emit';

import type { EventRow } from '../types';

describe('emitEvent', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM events').run();
  });

  it('inserts a row and returns it with assigned id and created_at', () => {
    const row = emitEvent({
      source: 'harness',
      event_type: 'feature_list_created',
      session_id: 'app-abc',
      project_path: '/tmp/p',
      source_pk: 'fl-1',
      payload: { foo: 'bar' },
    });

    expect(row.id).toBeGreaterThan(0);
    expect(row.source).toBe('harness');
    expect(row.event_type).toBe('feature_list_created');
    expect(row.payload).toEqual({ foo: 'bar' });
    expect(row.created_at).toBeGreaterThan(0);

    const persisted = db.prepare('SELECT * FROM events WHERE id = ?').get(row.id) as {
      payload: string;
      source: string;
    };
    expect(persisted.source).toBe('harness');
    expect(JSON.parse(persisted.payload)).toEqual({ foo: 'bar' });
  });

  it('emits "event" on the bus with the inserted row after persist', () => {
    const seen: EventRow[] = [];
    const listener = (row: EventRow) => seen.push(row);
    bus.on('event', listener);

    try {
      const row = emitEvent({ source: 'tasks', event_type: 'todo_created' });
      expect(seen).toHaveLength(1);
      expect(seen[0].id).toBe(row.id);
      expect(seen[0].source).toBe('tasks');
    } finally {
      bus.off('event', listener);
    }
  });

  it('rejects unknown source via SQLite CHECK constraint', () => {
    expect(() =>
      // @ts-expect-error — deliberately invalid
      emitEvent({ source: 'bogus', event_type: 'x' })
    ).toThrow(/CHECK/i);
  });

  it('isolates subscriber errors — other listeners still fire', () => {
    const seen: number[] = [];
    const throwingListener = () => {
      throw new Error('boom');
    };
    const goodListener = (row: EventRow) => seen.push(row.id);

    bus.on('event', throwingListener);
    bus.on('event', goodListener);

    try {
      const row = emitEvent({ source: 'session', event_type: 'session_created' });
      expect(seen).toEqual([row.id]);
    } finally {
      bus.off('event', throwingListener);
      bus.off('event', goodListener);
    }
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest server/services/event-bus/__tests__/emit.test.ts`
Expected: FAIL — `Cannot find module '../emit'`

- [ ] **Step 3: Implement `emit.ts`**

```ts
// server/services/event-bus/emit.ts
import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

import { bus } from './bus';

import type { EventRow, NewEvent } from './types';

const log = createLogger(import.meta.url);

const INSERT_SQL = `
  INSERT INTO events (source, event_type, session_id, project_path, source_pk, payload)
  VALUES (?, ?, ?, ?, ?, ?)
`;
const SELECT_BY_ID_SQL = `SELECT * FROM events WHERE id = ?`;

interface PersistedRow {
  id: number;
  source: string;
  event_type: string;
  session_id: string | null;
  project_path: string | null;
  source_pk: string | null;
  payload: string | null;
  created_at: number;
}

function toEventRow(r: PersistedRow): EventRow {
  return {
    id: r.id,
    source: r.source as EventRow['source'],
    event_type: r.event_type,
    session_id: r.session_id,
    project_path: r.project_path,
    source_pk: r.source_pk,
    payload: r.payload === null ? null : safeParse(r.payload),
    created_at: r.created_at,
  };
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

export function emitEvent(input: NewEvent): EventRow {
  const payloadJson = input.payload === undefined ? null : JSON.stringify(input.payload);
  const result = db
    .prepare(INSERT_SQL)
    .run(
      input.source,
      input.event_type,
      input.session_id ?? null,
      input.project_path ?? null,
      input.source_pk ?? null,
      payloadJson
    ) as { lastInsertRowid: number };

  const persisted = db.prepare(SELECT_BY_ID_SQL).get(result.lastInsertRowid) as PersistedRow;
  const row = toEventRow(persisted);

  // Use emit-with-isolated-errors: any sync listener that throws must not
  // propagate back to the source write path.
  for (const listener of bus.listeners('event')) {
    try {
      (listener as (r: EventRow) => unknown)(row);
    } catch (err) {
      log.error('event-bus subscriber threw; isolated', {
        err: err as Error,
        source: row.source,
        event_type: row.event_type,
        id: row.id,
      });
    }
  }

  return row;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest server/services/event-bus/__tests__/emit.test.ts`
Expected: PASS — 4 tests

- [ ] **Step 5: Commit**

```bash
git add server/services/event-bus/emit.ts server/services/event-bus/__tests__/emit.test.ts
git commit -m "feat(event-bus): emitEvent with sync INSERT + isolated subscriber dispatch (S3 Task 1.4)"
```

---

## Task 1.5: `subscribe` SDK (TDD)

**Files:**

- Create: `server/services/event-bus/subscribe.ts`
- Create: `server/services/event-bus/__tests__/subscribe.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// server/services/event-bus/__tests__/subscribe.test.ts
import { db } from '@server/database/connection';
import { emitEvent } from '../emit';
import { subscribe } from '../subscribe';

import type { EventRow } from '../types';

describe('subscribe', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM events').run();
  });

  it('backfills events with id > since in ascending id order', () => {
    const a = emitEvent({ source: 'harness', event_type: 'a' });
    const b = emitEvent({ source: 'harness', event_type: 'b' });
    const c = emitEvent({ source: 'harness', event_type: 'c' });

    const seen: EventRow[] = [];
    const sub = subscribe({ since: a.id }, (e) => {
      seen.push(e);
    });

    expect(seen.map((e) => e.id)).toEqual([b.id, c.id]);
    sub.unsubscribe();
  });

  it('delivers live events after backfill completes', () => {
    const before = emitEvent({ source: 'harness', event_type: 'old' });

    const seen: EventRow[] = [];
    const sub = subscribe({ since: before.id }, (e) => seen.push(e));

    const live1 = emitEvent({ source: 'harness', event_type: 'live1' });
    const live2 = emitEvent({ source: 'tasks', event_type: 'live2' });

    expect(seen.map((e) => e.id)).toEqual([live1.id, live2.id]);
    sub.unsubscribe();
  });

  it('filters by sources', () => {
    const seen: EventRow[] = [];
    const sub = subscribe({ sources: ['tasks'] }, (e) => seen.push(e));

    emitEvent({ source: 'harness', event_type: 'x' });
    const t = emitEvent({ source: 'tasks', event_type: 'todo_created' });
    emitEvent({ source: 'session', event_type: 'session_created' });

    expect(seen.map((e) => e.id)).toEqual([t.id]);
    sub.unsubscribe();
  });

  it('filters by sessionId', () => {
    const seen: EventRow[] = [];
    const sub = subscribe({ sessionId: 'app-target' }, (e) => seen.push(e));

    emitEvent({ source: 'session', event_type: 'session_created', session_id: 'app-other' });
    const wanted = emitEvent({
      source: 'session',
      event_type: 'session_created',
      session_id: 'app-target',
    });

    expect(seen.map((e) => e.id)).toEqual([wanted.id]);
    sub.unsubscribe();
  });

  it('filters by projectPath', () => {
    const seen: EventRow[] = [];
    const sub = subscribe({ projectPath: '/tmp/wanted' }, (e) => seen.push(e));

    emitEvent({ source: 'session', event_type: 'session_created', project_path: '/tmp/other' });
    const wanted = emitEvent({
      source: 'session',
      event_type: 'session_created',
      project_path: '/tmp/wanted',
    });

    expect(seen.map((e) => e.id)).toEqual([wanted.id]);
    sub.unsubscribe();
  });

  it('does not deliver after unsubscribe', () => {
    const seen: EventRow[] = [];
    const sub = subscribe({}, (e) => seen.push(e));
    sub.unsubscribe();
    emitEvent({ source: 'harness', event_type: 'x' });
    expect(seen).toEqual([]);
  });

  it('AbortSignal unsubscribes', () => {
    const ac = new AbortController();
    const seen: EventRow[] = [];
    subscribe({ signal: ac.signal }, (e) => seen.push(e));
    ac.abort();
    emitEvent({ source: 'harness', event_type: 'x' });
    expect(seen).toEqual([]);
  });

  it('exposes cursor as the id of the last delivered event', () => {
    const a = emitEvent({ source: 'harness', event_type: 'a' });
    const b = emitEvent({ source: 'harness', event_type: 'b' });
    const sub = subscribe({ since: 0 }, () => {});
    expect(sub.cursor).toBe(b.id);
    const c = emitEvent({ source: 'harness', event_type: 'c' });
    expect(sub.cursor).toBe(c.id);
    sub.unsubscribe();
    void a;
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest server/services/event-bus/__tests__/subscribe.test.ts`
Expected: FAIL — `Cannot find module '../subscribe'`

- [ ] **Step 3: Implement `subscribe.ts`**

```ts
// server/services/event-bus/subscribe.ts
import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

import { bus } from './bus';

import type { EventRow, EventSource, Subscription, SubscribeOptions } from './types';

const log = createLogger(import.meta.url);

interface PersistedRow {
  id: number;
  source: string;
  event_type: string;
  session_id: string | null;
  project_path: string | null;
  source_pk: string | null;
  payload: string | null;
  created_at: number;
}

function rowFromPersisted(r: PersistedRow): EventRow {
  return {
    id: r.id,
    source: r.source as EventSource,
    event_type: r.event_type,
    session_id: r.session_id,
    project_path: r.project_path,
    source_pk: r.source_pk,
    payload: r.payload === null ? null : safeParse(r.payload),
    created_at: r.created_at,
  };
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

function matches(row: EventRow, opts: SubscribeOptions): boolean {
  if (opts.sources && !opts.sources.includes(row.source)) return false;
  if (opts.sessionId && row.session_id !== opts.sessionId) return false;
  if (opts.projectPath && row.project_path !== opts.projectPath) return false;
  return true;
}

export function subscribe(
  options: SubscribeOptions,
  onEvent: (event: EventRow) => void | Promise<void>
): Subscription {
  let cursor = 0;
  let active = true;

  const deliver = (row: EventRow) => {
    try {
      const ret = onEvent(row);
      if (ret instanceof Promise) {
        ret.catch((err) =>
          log.error('event-bus subscriber promise rejected', {
            err: err as Error,
            id: row.id,
          })
        );
      }
      cursor = row.id;
    } catch (err) {
      log.error('event-bus subscriber threw', { err: err as Error, id: row.id });
      // Still advance cursor so we don't redeliver on future backfills.
      cursor = row.id;
    }
  };

  // Backfill
  if (options.since !== undefined) {
    const rows = db
      .prepare(`SELECT * FROM events WHERE id > ? ORDER BY id ASC`)
      .all(options.since) as PersistedRow[];
    for (const r of rows) {
      const row = rowFromPersisted(r);
      if (matches(row, options)) deliver(row);
    }
  }

  const liveListener = (row: EventRow) => {
    if (!active) return;
    if (matches(row, options)) deliver(row);
  };
  bus.on('event', liveListener);

  const unsubscribe = () => {
    if (!active) return;
    active = false;
    bus.off('event', liveListener);
  };

  if (options.signal) {
    if (options.signal.aborted) {
      unsubscribe();
    } else {
      options.signal.addEventListener('abort', unsubscribe, { once: true });
    }
  }

  return {
    unsubscribe,
    get cursor() {
      return cursor;
    },
  };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest server/services/event-bus/__tests__/subscribe.test.ts`
Expected: PASS — 8 tests

- [ ] **Step 5: Commit**

```bash
git add server/services/event-bus/subscribe.ts server/services/event-bus/__tests__/subscribe.test.ts
git commit -m "feat(event-bus): subscribe SDK with backfill + live + filters (S3 Task 1.5)"
```

---

## Task 1.6: Public index + concurrency test

**Files:**

- Create: `server/services/event-bus/index.ts`
- Create: `server/services/event-bus/__tests__/concurrent.test.ts`

- [ ] **Step 1: Write `index.ts`**

```ts
// server/services/event-bus/index.ts
export { emitEvent } from './emit';
export { subscribe } from './subscribe';
export { bus } from './bus';
export { EVENT_SOURCES } from './types';
export type { EventRow, EventSource, NewEvent, SubscribeOptions, Subscription } from './types';
```

- [ ] **Step 2: Write the failing concurrency test**

```ts
// server/services/event-bus/__tests__/concurrent.test.ts
import { db } from '@server/database/connection';
import { emitEvent, subscribe } from '@server/services/event-bus';

import type { EventRow } from '@server/services/event-bus';

describe('event-bus concurrency', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM events').run();
  });

  it('100 sequential emits deliver in monotonic id order to one subscriber', () => {
    const seen: number[] = [];
    const sub = subscribe({}, (e: EventRow) => seen.push(e.id));

    for (let i = 0; i < 100; i++) {
      emitEvent({ source: 'tasks', event_type: 'todo_created', source_pk: String(i) });
    }

    expect(seen).toHaveLength(100);
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]).toBeGreaterThan(seen[i - 1]);
    }
    sub.unsubscribe();
  });

  it('one throwing subscriber does not affect other subscribers', () => {
    const goodSeen: number[] = [];
    const subBad = subscribe({}, () => {
      throw new Error('boom');
    });
    const subGood = subscribe({}, (e) => goodSeen.push(e.id));

    const r = emitEvent({ source: 'harness', event_type: 'x' });
    expect(goodSeen).toEqual([r.id]);

    subBad.unsubscribe();
    subGood.unsubscribe();
  });
});
```

- [ ] **Step 3: Run tests**

Run: `npx jest server/services/event-bus/__tests__/concurrent.test.ts`
Expected: PASS — 2 tests

- [ ] **Step 4: Run full event-bus unit suite**

Run: `npx jest server/services/event-bus/__tests__/`
Expected: PASS — 14 tests total (emit:4 + subscribe:8 + concurrent:2)

- [ ] **Step 5: Commit**

```bash
git add server/services/event-bus/index.ts server/services/event-bus/__tests__/concurrent.test.ts
git commit -m "feat(event-bus): public exports + concurrency tests (S3 Task 1.6)"
```

---

# Phase 2 — Source hooks (six independent tasks; may parallelize)

Each task below: read the hook site, splice in `emitEvent(...)`, add a regression test, run it, commit.

## Task 2.1: harness — `createEvent` double-write

**Files:**

- Modify: `server/harness/database/harness-db.ts` (function `createEvent`, ~line 1611)
- Create: `server/__tests__/regressions/event-bus-harness-double-write.test.ts`

- [ ] **Step 1: Write the failing regression test**

```ts
// server/__tests__/regressions/event-bus-harness-double-write.test.ts
import { db } from '@server/database/connection';
import { harnessDb } from '@server/harness/database/harness-db';

describe('regression: harness.createEvent → events double-write', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM events').run();
    db.prepare("DELETE FROM harness_events WHERE feature_list_id LIKE 'rg-fl-%'").run();
    db.prepare("DELETE FROM feature_lists WHERE id LIKE 'rg-fl-%'").run();
  });

  it('inserts a row into events table when harness.createEvent is called', () => {
    // Minimal feature_list so FK (if any) is satisfied — adapt to actual schema if FK not enforced.
    const flId = 'rg-fl-1';
    try {
      db.prepare(
        "INSERT OR IGNORE INTO feature_lists (id, owner_session_id, name) VALUES (?, '', '')"
      ).run(flId);
    } catch {
      // schema may differ; ignore — harness_events has no strict FK to feature_lists in current build
    }

    harnessDb.createEvent({
      featureListId: flId,
      eventType: 'feature_list_created',
      sessionId: 'app-x',
      payload: { foo: 1 },
    });

    const rows = db
      .prepare("SELECT * FROM events WHERE source = 'harness' AND source_pk = ?")
      .all(flId) as Array<{ event_type: string; session_id: string | null }>;

    expect(rows).toHaveLength(1);
    expect(rows[0].event_type).toBe('feature_list_created');
    expect(rows[0].session_id).toBe('app-x');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest server/__tests__/regressions/event-bus-harness-double-write.test.ts`
Expected: FAIL — `expected 1, received 0`

- [ ] **Step 3: Insert the hook in `harness-db.ts`**

In `harness-db.ts`, at the top with the other imports, add:

```ts
import { emitEvent } from '@server/services/event-bus';
```

Inside `createEvent(...)`, just before the final `return { ... }`, add:

```ts
// S3 Event Bus: double-write
try {
  emitEvent({
    source: 'harness',
    event_type: eventType,
    session_id: sessionId ?? undefined,
    source_pk: featureListId,
    payload: payload ?? undefined,
  });
} catch (err) {
  log.error('event-bus double-write failed (harness.createEvent)', {
    err: err as Error,
    featureListId,
    eventType,
  });
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest server/__tests__/regressions/event-bus-harness-double-write.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/harness/database/harness-db.ts server/__tests__/regressions/event-bus-harness-double-write.test.ts
git commit -m "feat(event-bus): harness.createEvent → events double-write (S3 Task 2.1)"
```

---

## Task 2.2: scheduler — `createJobRun` / `updateJobRun` lifecycle

**Files:**

- Modify: `server/services/scheduler.ts` (call sites for `createJobRun` ~lines 172, 179 and `updateJobRun` ~lines 245, 249)
- Create: `server/__tests__/regressions/event-bus-scheduler-job-lifecycle.test.ts`

- [ ] **Step 1: Write the failing regression test**

```ts
// server/__tests__/regressions/event-bus-scheduler-job-lifecycle.test.ts
import { db } from '@server/database/connection';
import { createJobRun, updateJobRun } from '@server/database/scheduler';
import { emitEvent } from '@server/services/event-bus';

// We assert at the wrapper-call-site level: scheduler.ts is responsible for
// emitting events around createJobRun/updateJobRun. The simplest unit-level
// regression: directly exercise the scheduler service helpers used at those
// call sites. Since scheduler.ts is a long file, we test the contract by
// invoking the smallest unit that runs through the affected branch.

describe('regression: scheduler lifecycle → events', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM events').run();
  });

  it('emits job_started + job_completed when scheduler wraps a successful run', async () => {
    const { emitJobStarted, emitJobCompleted } = await import('@server/services/scheduler');
    // Helpers must be exported from scheduler.ts (added in Step 3).
    const jobId = 'rg-job-1';
    emitJobStarted(jobId, 'rg-run-1');
    emitJobCompleted(jobId, 'rg-run-1', { sessionId: 'app-y' });

    const rows = db
      .prepare(
        "SELECT event_type, source_pk FROM events WHERE source = 'scheduler' AND source_pk = ? ORDER BY id"
      )
      .all(jobId) as Array<{ event_type: string; source_pk: string }>;
    expect(rows.map((r) => r.event_type)).toEqual(['job_started', 'job_completed']);
  });

  it('emits job_failed with error payload', async () => {
    const { emitJobFailed } = await import('@server/services/scheduler');
    const jobId = 'rg-job-2';
    emitJobFailed(jobId, 'rg-run-2', 'boom');
    const row = db
      .prepare(
        "SELECT event_type, payload FROM events WHERE source = 'scheduler' AND source_pk = ?"
      )
      .get(jobId) as { event_type: string; payload: string };
    expect(row.event_type).toBe('job_failed');
    expect(JSON.parse(row.payload)).toMatchObject({ error: 'boom', runId: 'rg-run-2' });
  });

  // Sanity: emitEvent itself works in this environment.
  it('control: emitEvent works', () => {
    const r = emitEvent({ source: 'scheduler', event_type: 'test' });
    expect(r.id).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest server/__tests__/regressions/event-bus-scheduler-job-lifecycle.test.ts`
Expected: FAIL — `emitJobStarted is not a function` (helpers not exported yet)

- [ ] **Step 3: Add helpers to `server/services/scheduler.ts`**

At the top of `scheduler.ts` add:

```ts
import { emitEvent } from '@server/services/event-bus';
```

Below the existing imports, add three exported helpers near the top of the module:

```ts
export function emitJobStarted(jobId: string, runId: string): void {
  try {
    emitEvent({
      source: 'scheduler',
      event_type: 'job_started',
      source_pk: jobId,
      payload: { runId, fired_at: Date.now() },
    });
  } catch (err) {
    log.error('event-bus emit failed (job_started)', { err: err as Error, jobId });
  }
}

export function emitJobCompleted(
  jobId: string,
  runId: string,
  opts: { sessionId?: string } = {}
): void {
  try {
    emitEvent({
      source: 'scheduler',
      event_type: 'job_completed',
      session_id: opts.sessionId,
      source_pk: jobId,
      payload: { runId, completed_at: Date.now() },
    });
  } catch (err) {
    log.error('event-bus emit failed (job_completed)', { err: err as Error, jobId });
  }
}

export function emitJobFailed(jobId: string, runId: string, error: string): void {
  try {
    emitEvent({
      source: 'scheduler',
      event_type: 'job_failed',
      source_pk: jobId,
      payload: { runId, error, failed_at: Date.now() },
    });
  } catch (err) {
    log.error('event-bus emit failed (job_failed)', { err: err as Error, jobId });
  }
}

export function emitJobSkipped(jobId: string, runId: string): void {
  try {
    emitEvent({
      source: 'scheduler',
      event_type: 'job_skipped',
      source_pk: jobId,
      payload: { runId, skipped_at: Date.now() },
    });
  } catch (err) {
    log.error('event-bus emit failed (job_skipped)', { err: err as Error, jobId });
  }
}
```

Then in the existing dispatcher (near the call sites listed in spec §6), wire them in:

- After `createJobRun(job.id, 'skipped')` (~line 172): add `emitJobSkipped(job.id, runId);` (note: re-bind `runId` if needed; if the code path has no run id, use `''`).
- After `const runId = createJobRun(job.id, 'running')` (~line 179): add `emitJobStarted(job.id, runId);`
- After `updateJobRun(runId, 'completed', sessionId)` (~line 245): add `emitJobCompleted(job.id, runId, { sessionId });`
- After `updateJobRun(runId, 'failed', undefined, errorMsg)` (~line 249): add `emitJobFailed(job.id, runId, errorMsg);`

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest server/__tests__/regressions/event-bus-scheduler-job-lifecycle.test.ts`
Expected: PASS — 3 tests

- [ ] **Step 5: Commit**

```bash
git add server/services/scheduler.ts server/__tests__/regressions/event-bus-scheduler-job-lifecycle.test.ts
git commit -m "feat(event-bus): scheduler job lifecycle → events (S3 Task 2.2)"
```

---

## Task 2.3: tasks — TodoWrite status transitions

**Files:**

- Modify: `server/services/todo-write-recorder.ts`
- Create: `server/__tests__/regressions/event-bus-tasks-status-transition.test.ts`

- [ ] **Step 1: Write the failing regression test**

```ts
// server/__tests__/regressions/event-bus-tasks-status-transition.test.ts
import { db } from '@server/database/connection';
import { recordTodoWriteIfPresent } from '@server/services/todo-write-recorder';

describe('regression: tasks status transitions → events', () => {
  const sessionId = 'app-rg-todos';
  const projectPath = '/tmp/rg';

  beforeEach(() => {
    db.prepare('DELETE FROM events').run();
    db.prepare('DELETE FROM session_tasks WHERE session_id = ?').run(sessionId);
  });

  function fireTodoWrite(todos: Array<{ content: string; status: string; activeForm?: string }>) {
    // Simulate the assistant-message shape that recordTodoWriteIfPresent expects.
    const messages = [
      {
        message: {
          role: 'assistant',
          content: [
            {
              type: 'tool_use',
              name: 'TodoWrite',
              input: { todos },
            },
          ],
        },
      },
    ];
    recordTodoWriteIfPresent(messages as never, sessionId, projectPath);
  }

  it('emits todo_created when a new task appears', () => {
    fireTodoWrite([{ content: 'A', activeForm: 'doing A', status: 'pending' }]);
    const rows = db
      .prepare("SELECT event_type FROM events WHERE source = 'tasks' ORDER BY id")
      .all() as Array<{ event_type: string }>;
    expect(rows.map((r) => r.event_type)).toContain('todo_created');
  });

  it('emits todo_in_progress and todo_completed on transitions', () => {
    fireTodoWrite([{ content: 'A', activeForm: 'doing A', status: 'pending' }]);
    db.prepare('DELETE FROM events').run();

    fireTodoWrite([{ content: 'A', activeForm: 'doing A', status: 'in_progress' }]);
    fireTodoWrite([{ content: 'A', activeForm: 'doing A', status: 'completed' }]);

    const types = (
      db
        .prepare("SELECT event_type FROM events WHERE source = 'tasks' ORDER BY id")
        .all() as Array<{ event_type: string }>
    ).map((r) => r.event_type);
    expect(types).toEqual(['todo_in_progress', 'todo_completed']);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest server/__tests__/regressions/event-bus-tasks-status-transition.test.ts`
Expected: FAIL — events empty.

- [ ] **Step 3: Insert hooks in `todo-write-recorder.ts`**

Read the current `recordTodoWriteIfPresent` function. Before the `upsertFrame` call, fetch the prior frame's todos for the session (use existing `sessionTasksDb.getFrame(sessionId)` or equivalent — check actual API; if not exported, call `db.prepare("SELECT todos_json FROM session_tasks WHERE session_id = ? ORDER BY id DESC LIMIT 1").get(sessionId)` directly).

After `upsertFrame` succeeds, diff prior vs new todos by `content` key, emit one event per transition:

```ts
import { emitEvent } from '@server/services/event-bus';

// ... inside recordTodoWriteIfPresent, after successful upsertFrame:

function statusToEventType(from: string | null, to: string): string | null {
  if (from === null) return 'todo_created';
  if (from === to) return null;
  if (to === 'in_progress') return 'todo_in_progress';
  if (to === 'completed') return 'todo_completed';
  if (to === 'abandoned' || to === 'failed') return 'todo_abandoned';
  return null;
}

try {
  // priorTodos: from the previous frame (null if first frame)
  // newTodos: from the current write
  const priorMap = new Map<string, string>((priorTodos ?? []).map((t) => [t.content, t.status]));
  for (const t of newTodos) {
    const fromStatus = priorMap.get(t.content) ?? null;
    const eventType = statusToEventType(fromStatus, t.status);
    if (!eventType) continue;
    emitEvent({
      source: 'tasks',
      event_type: eventType,
      session_id: sessionId,
      project_path: projectPath,
      source_pk: t.content, // task content acts as stable key within a session
      payload: { content: t.content, from_status: fromStatus, to_status: t.status },
    });
  }
} catch (err) {
  log.error('event-bus emit failed (tasks)', { err: err as Error, sessionId });
}
```

If the shape of `recordTodoWriteIfPresent` does not match (it may extract todos differently), adapt — but keep the diff-then-emit logic intact.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest server/__tests__/regressions/event-bus-tasks-status-transition.test.ts`
Expected: PASS — 2 tests

- [ ] **Step 5: Commit**

```bash
git add server/services/todo-write-recorder.ts server/__tests__/regressions/event-bus-tasks-status-transition.test.ts
git commit -m "feat(event-bus): TodoWrite status transitions → events (S3 Task 2.3)"
```

---

## Task 2.4: messages — `master_messages` lifecycle

**Files:**

- Modify: `server/database/master-messages.ts`
- Create: `server/__tests__/regressions/event-bus-messages-double-write.test.ts`

⚠️ **Spec-vs-code:** spec §6 references `updateStatus`; actual API is `markProcessing` / `markHandled` / `dismissMessage`. We wrap all three.

- [ ] **Step 1: Write the failing regression test**

```ts
// server/__tests__/regressions/event-bus-messages-double-write.test.ts
import { db } from '@server/database/connection';
import { masterMessagesDb } from '@server/database/master-messages';

describe('regression: master_messages → events', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM events').run();
    db.prepare("DELETE FROM master_messages WHERE from_session_id LIKE 'app-rg-msg%'").run();
  });

  it('emits message_created on createMessage', () => {
    const { id } = masterMessagesDb.createMessage(
      'app-rg-msg-1',
      '/tmp/p',
      'help_request',
      'summary',
      { priority: 'normal' }
    );
    const rows = db
      .prepare(
        "SELECT event_type, source_pk FROM events WHERE source = 'messages' AND source_pk = ?"
      )
      .all(String(id)) as Array<{ event_type: string }>;
    expect(rows.map((r) => r.event_type)).toEqual(['message_created']);
  });

  it('emits message_status_changed on markProcessing / markHandled / dismissMessage', () => {
    const { id } = masterMessagesDb.createMessage('app-rg-msg-2', '/tmp/p', 't', 's', {});
    db.prepare('DELETE FROM events').run();

    masterMessagesDb.markProcessing(Number(id), 'app-handler');
    masterMessagesDb.markHandled(Number(id), 'app-handler', 'ok');

    const types = (
      db
        .prepare(
          "SELECT event_type, payload FROM events WHERE source = 'messages' AND source_pk = ? ORDER BY id"
        )
        .all(String(id)) as Array<{ event_type: string; payload: string }>
    ).map((r) => r.event_type);

    expect(types).toEqual(['message_status_changed', 'message_status_changed']);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest server/__tests__/regressions/event-bus-messages-double-write.test.ts`
Expected: FAIL.

- [ ] **Step 3: Insert hooks in `master-messages.ts`**

At top of file:

```ts
import { emitEvent } from '@server/services/event-bus';
```

In `createMessage`, after the `INSERT` and before returning, add:

```ts
try {
  emitEvent({
    source: 'messages',
    event_type: 'message_created',
    session_id: fromSessionId,
    project_path: fromProjectPath,
    source_pk: String(result.lastInsertRowid),
    payload: { type, priority, summary },
  });
} catch (err) {
  log.error('event-bus emit failed (messages.createMessage)', { err: err as Error });
}
```

(If `log` is not imported in this file, add `import { createLogger } from '@server/utils/logger';` and `const log = createLogger(import.meta.url);`.)

In each of `markProcessing`, `markHandled`, `dismissMessage`, after the UPDATE runs and `result.changes > 0`, add a status-change emit (vary `to_status` accordingly):

```ts
if (result.changes > 0) {
  try {
    emitEvent({
      source: 'messages',
      event_type: 'message_status_changed',
      source_pk: String(messageId),
      payload: { to_status: 'processing' /* or 'handled' or 'dismissed' */, handledBy },
    });
  } catch (err) {
    log.error('event-bus emit failed (messages.markProcessing)', { err: err as Error });
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest server/__tests__/regressions/event-bus-messages-double-write.test.ts`
Expected: PASS — 2 tests

- [ ] **Step 5: Commit**

```bash
git add server/database/master-messages.ts server/__tests__/regressions/event-bus-messages-double-write.test.ts
git commit -m "feat(event-bus): master_messages create/markProcessing/markHandled/dismiss → events (S3 Task 2.4)"
```

---

## Task 2.5: session lifecycle — create / abort / complete

**Files:**

- Modify: `server/services/session-orchestrator.ts` (session create path)
- Modify: `server/claude-sdk/core.ts` (`abortClaudeSDKSession` ~line 784)
- Modify: `server/claude-sdk/message-loop.ts` (`handleQueryCompletion` ~line 857)
- Create: `server/__tests__/regressions/event-bus-session-lifecycle.test.ts`

- [ ] **Step 1: Write the failing regression test**

```ts
// server/__tests__/regressions/event-bus-session-lifecycle.test.ts
import { db } from '@server/database/connection';
import { emitEvent } from '@server/services/event-bus';

// We assert via small wrapper helpers exported from each module so the test
// stays independent of the surrounding service setup (orchestrator/SDK both
// have many dependencies that are painful to bootstrap in jest).

describe('regression: session lifecycle → events', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM events').run();
  });

  it('emits session_created with model/project_path', async () => {
    const { emitSessionCreated } = await import('@server/services/session-orchestrator');
    emitSessionCreated('app-rg-s-1', '/tmp/p', 'claude-sonnet-4-6');
    const row = db
      .prepare("SELECT event_type, payload FROM events WHERE source = 'session' AND source_pk = ?")
      .get('app-rg-s-1') as { event_type: string; payload: string };
    expect(row.event_type).toBe('session_created');
    expect(JSON.parse(row.payload)).toMatchObject({ model: 'claude-sonnet-4-6' });
  });

  it('emits session_aborted', async () => {
    const { emitSessionAborted } = await import('@server/claude-sdk/core');
    emitSessionAborted('app-rg-s-2');
    const row = db
      .prepare("SELECT event_type FROM events WHERE source = 'session' AND source_pk = ?")
      .get('app-rg-s-2') as { event_type: string };
    expect(row.event_type).toBe('session_aborted');
  });

  it('emits session_completed', async () => {
    const { emitSessionCompleted } = await import('@server/claude-sdk/message-loop');
    emitSessionCompleted('app-rg-s-3');
    const row = db
      .prepare("SELECT event_type FROM events WHERE source = 'session' AND source_pk = ?")
      .get('app-rg-s-3') as { event_type: string };
    expect(row.event_type).toBe('session_completed');
  });

  it('control: emitEvent works', () => {
    expect(emitEvent({ source: 'session', event_type: 'test' }).id).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest server/__tests__/regressions/event-bus-session-lifecycle.test.ts`
Expected: FAIL — `emitSessionCreated is not a function`.

- [ ] **Step 3: Add helpers + wire them at the existing sites**

In `server/services/session-orchestrator.ts`:

```ts
import { emitEvent } from '@server/services/event-bus';

export function emitSessionCreated(appSessionId: string, projectPath: string, model: string): void {
  try {
    emitEvent({
      source: 'session',
      event_type: 'session_created',
      session_id: appSessionId,
      project_path: projectPath,
      source_pk: appSessionId,
      payload: { model },
    });
  } catch (err) {
    log.error('event-bus emit failed (session_created)', { err: err as Error, appSessionId });
  }
}
```

(Use the file's existing `log` import; if absent, add `createLogger`.)

In the orchestrator's session-create code path, call `emitSessionCreated(appSessionId, projectPath, model)` after the session row is persisted (search for where the new app_session is INSERTed).

In `server/claude-sdk/core.ts`, near the top imports:

```ts
import { emitEvent } from '@server/services/event-bus';

export function emitSessionAborted(appSessionId: string): void {
  try {
    emitEvent({
      source: 'session',
      event_type: 'session_aborted',
      session_id: appSessionId,
      source_pk: appSessionId,
    });
  } catch (err) {
    log.error('event-bus emit failed (session_aborted)', { err: err as Error, appSessionId });
  }
}
```

Inside `abortClaudeSDKSession` (~line 784), after the abort succeeds, call `emitSessionAborted(sessionId);`. Add `emitSessionAborted` to the existing `export { ... }` block.

In `server/claude-sdk/message-loop.ts`:

```ts
import { emitEvent } from '@server/services/event-bus';

export function emitSessionCompleted(appSessionId: string): void {
  try {
    emitEvent({
      source: 'session',
      event_type: 'session_completed',
      session_id: appSessionId,
      source_pk: appSessionId,
    });
  } catch (err) {
    log.error('event-bus emit failed (session_completed)', { err: err as Error, appSessionId });
  }
}
```

Inside `handleQueryCompletion` (~line 857), at a point where the query has succeeded normally (not error/abort), call `emitSessionCompleted(sessionId);`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest server/__tests__/regressions/event-bus-session-lifecycle.test.ts`
Expected: PASS — 4 tests

- [ ] **Step 5: Commit**

```bash
git add server/services/session-orchestrator.ts server/claude-sdk/core.ts server/claude-sdk/message-loop.ts server/__tests__/regressions/event-bus-session-lifecycle.test.ts
git commit -m "feat(event-bus): session lifecycle (create/abort/complete) → events (S3 Task 2.5)"
```

---

## Task 2.6: feature_item — status transitions

**Files:**

- Modify: `server/harness/database/harness-db.ts` (function `updateFeature` ~line 1059)
- Create: `server/__tests__/regressions/event-bus-feature-status-changed.test.ts`

- [ ] **Step 1: Write the failing regression test**

```ts
// server/__tests__/regressions/event-bus-feature-status-changed.test.ts
import { db } from '@server/database/connection';
import { harnessDb } from '@server/harness/database/harness-db';

describe('regression: feature_item status changes → events', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM events').run();
    db.prepare("DELETE FROM feature_items WHERE id LIKE 'rg-fi-%'").run();
    db.prepare("DELETE FROM feature_lists WHERE id LIKE 'rg-fl-%'").run();
  });

  it('emits feature_status_changed only when status actually flips', () => {
    const flId = 'rg-fl-3';
    const fiId = 'rg-fi-3';
    db.prepare("INSERT INTO feature_lists (id, owner_session_id, name) VALUES (?, '', '')").run(
      flId
    );
    db.prepare(
      "INSERT INTO feature_items (id, feature_list_id, title, status) VALUES (?, ?, 't', 'pending')"
    ).run(fiId, flId);

    // Same-status update: no event
    harnessDb.updateFeature(fiId, { status: 'pending' });
    let rows = db
      .prepare("SELECT * FROM events WHERE source = 'feature_item' AND source_pk = ?")
      .all(fiId) as Array<{ event_type: string; payload: string }>;
    expect(rows).toHaveLength(0);

    // Real transition: one event
    harnessDb.updateFeature(fiId, { status: 'in_progress' }, 'app-z');
    rows = db
      .prepare("SELECT * FROM events WHERE source = 'feature_item' AND source_pk = ?")
      .all(fiId) as Array<{ event_type: string; payload: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0].event_type).toBe('feature_status_changed');
    expect(JSON.parse(rows[0].payload)).toMatchObject({
      from_status: 'pending',
      to_status: 'in_progress',
      feature_list_id: flId,
    });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest server/__tests__/regressions/event-bus-feature-status-changed.test.ts`
Expected: FAIL.

- [ ] **Step 3: Add prior-status read + post-update emit in `updateFeature`**

At the top of `updateFeature` (before the lock conflict check is fine — it reads `locked_by`; we add a second small SELECT for `status` and `feature_list_id`), capture:

```ts
const prior = db
  .prepare('SELECT status, feature_list_id FROM feature_items WHERE id = ? AND deleted_at IS NULL')
  .get(featureId) as { status: string; feature_list_id: string } | undefined;
```

After the UPDATE runs and `result.changes > 0`, before returning success, emit only on actual flip:

```ts
if (result.changes > 0 && prior && prior.status !== input.status) {
  try {
    emitEvent({
      source: 'feature_item',
      event_type: 'feature_status_changed',
      session_id: requestSessionId ?? undefined,
      source_pk: featureId,
      payload: {
        feature_id: featureId,
        feature_list_id: prior.feature_list_id,
        from_status: prior.status,
        to_status: input.status,
      },
    });
  } catch (err) {
    log.error('event-bus emit failed (feature_status_changed)', {
      err: err as Error,
      featureId,
    });
  }
}
```

(The `emitEvent` import was already added in Task 2.1.)

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest server/__tests__/regressions/event-bus-feature-status-changed.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/harness/database/harness-db.ts server/__tests__/regressions/event-bus-feature-status-changed.test.ts
git commit -m "feat(event-bus): feature_item status flips → events (S3 Task 2.6)"
```

---

# Phase 3 — HTTP, cleanup, smoke

## Task 3.1: `GET /api/events` route (TDD)

**Files:**

- Create: `server/routes/events.ts`
- Create: `server/__tests__/routes/events.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// server/__tests__/routes/events.test.ts
import request from 'supertest';
import express from 'express';

import { db } from '@server/database/connection';
import eventsRoutes from '@server/routes/events';
import { emitEvent } from '@server/services/event-bus';

const app = express();
app.use('/api/events', eventsRoutes);

describe('GET /api/events', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM events').run();
  });

  it('returns events ascending by id with default limit', async () => {
    emitEvent({ source: 'harness', event_type: 'a' });
    emitEvent({ source: 'tasks', event_type: 'b' });

    const res = await request(app).get('/api/events');
    expect(res.status).toBe(200);
    expect(res.body.events).toHaveLength(2);
    expect(res.body.events[0].id).toBeLessThan(res.body.events[1].id);
    expect(res.body.has_more).toBe(false);
    expect(res.body.next_cursor).toBe(res.body.events[1].id);
  });

  it('filters by sources (comma-separated)', async () => {
    emitEvent({ source: 'harness', event_type: 'x' });
    emitEvent({ source: 'tasks', event_type: 'y' });

    const res = await request(app).get('/api/events?sources=tasks');
    expect(res.body.events.map((e: { source: string }) => e.source)).toEqual(['tasks']);
  });

  it('applies since/until cursor bounds', async () => {
    const a = emitEvent({ source: 'harness', event_type: 'a' });
    const b = emitEvent({ source: 'harness', event_type: 'b' });
    const c = emitEvent({ source: 'harness', event_type: 'c' });

    const res = await request(app).get(`/api/events?since=${a.id}&until=${b.id}`);
    expect(res.body.events.map((e: { id: number }) => e.id)).toEqual([b.id]);
    void c;
  });

  it('rejects limit > 1000', async () => {
    const res = await request(app).get('/api/events?limit=9999');
    expect(res.status).toBe(400);
  });

  it('rejects invalid source', async () => {
    const res = await request(app).get('/api/events?sources=bogus');
    expect(res.status).toBe(400);
  });

  it('reports has_more=true when count == limit', async () => {
    for (let i = 0; i < 3; i++) emitEvent({ source: 'harness', event_type: 't' });
    const res = await request(app).get('/api/events?limit=2');
    expect(res.body.events).toHaveLength(2);
    expect(res.body.has_more).toBe(true);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest server/__tests__/routes/events.test.ts`
Expected: FAIL — `Cannot find module '@server/routes/events'`

- [ ] **Step 3: Implement `server/routes/events.ts`**

```ts
// server/routes/events.ts
import express from 'express';

import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

import { EVENT_SOURCES, type EventSource } from '@server/services/event-bus';

import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);
const router = express.Router();

const VALID_SOURCES = new Set<EventSource>(EVENT_SOURCES);

function parseNumber(v: unknown, max?: number): number | undefined {
  if (typeof v !== 'string') return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return undefined;
  if (max !== undefined && n > max) return undefined;
  return n;
}

router.get('/', (req: Request, res: Response): void => {
  try {
    const sourcesRaw = req.query.sources;
    let sources: EventSource[] | undefined;
    if (typeof sourcesRaw === 'string' && sourcesRaw.length > 0) {
      sources = sourcesRaw.split(',').map((s) => s.trim()) as EventSource[];
      for (const s of sources) {
        if (!VALID_SOURCES.has(s)) {
          res.status(400).json({ error: `invalid source: ${s}` });
          return;
        }
      }
    }

    const sessionId = typeof req.query.session_id === 'string' ? req.query.session_id : undefined;
    const projectPath =
      typeof req.query.project_path === 'string' ? req.query.project_path : undefined;
    const since = parseNumber(req.query.since);
    const until = parseNumber(req.query.until);

    const limitRaw = req.query.limit;
    const limit = limitRaw === undefined ? 100 : parseNumber(limitRaw, 1000);
    if (limit === undefined) {
      res.status(400).json({ error: 'limit must be a number ≤ 1000' });
      return;
    }
    const offset = parseNumber(req.query.offset) ?? 0;

    const where: string[] = [];
    const params: (string | number)[] = [];
    if (since !== undefined) {
      where.push('id > ?');
      params.push(since);
    }
    if (until !== undefined) {
      where.push('id <= ?');
      params.push(until);
    }
    if (sources && sources.length > 0) {
      where.push(`source IN (${sources.map(() => '?').join(',')})`);
      params.push(...sources);
    }
    if (sessionId) {
      where.push('session_id = ?');
      params.push(sessionId);
    }
    if (projectPath) {
      where.push('project_path = ?');
      params.push(projectPath);
    }

    const sql =
      `SELECT * FROM events` +
      (where.length ? ` WHERE ${where.join(' AND ')}` : '') +
      ` ORDER BY id ASC LIMIT ? OFFSET ?`;
    params.push(limit, offset);

    const rows = db.prepare(sql).all(...params) as Array<{
      id: number;
      source: string;
      event_type: string;
      session_id: string | null;
      project_path: string | null;
      source_pk: string | null;
      payload: string | null;
      created_at: number;
    }>;

    const events = rows.map((r) => ({
      ...r,
      payload: r.payload === null ? null : safeParse(r.payload),
    }));

    res.json({
      events,
      next_cursor: events.length ? events[events.length - 1].id : (since ?? 0),
      has_more: events.length === limit,
    });
  } catch (err) {
    log.error('GET /api/events failed', { err: err as Error });
    res.status(500).json({ error: 'internal error' });
  }
});

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

export default router;
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest server/__tests__/routes/events.test.ts`
Expected: PASS — 6 tests

- [ ] **Step 5: Commit**

```bash
git add server/routes/events.ts server/__tests__/routes/events.test.ts
git commit -m "feat(event-bus): GET /api/events (S3 Task 3.1)"
```

---

## Task 3.2: Mount `/api/events` with auth

**Files:**

- Modify: `server/index/api-routes.ts`

- [ ] **Step 1: Add the import and mount**

In `server/index/api-routes.ts`, near the other route imports (~line 77), add:

```ts
import eventsRoutes from '@server/routes/events';
```

Near where other authenticated routes are mounted (e.g. `app.use('/api/tasks', authenticateToken, tasksRoutes);` ~line 582), add:

```ts
// S3 Event Bus — read-only debug endpoint
app.use('/api/events', authenticateToken, eventsRoutes);
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: PASS

- [ ] **Step 3: Restart worktree dev server and curl**

```bash
npm run dev:stop && npm run dev:start
```

(After it's up, in another shell with valid auth token — or skip auth assertion if not easy:)

```bash
curl -i http://localhost:<worktree-port>/api/events
```

Expected: 401 without auth header (proves the auth middleware is wired); with valid token: 200 + JSON.

- [ ] **Step 4: Commit**

```bash
git add server/index/api-routes.ts
git commit -m "feat(event-bus): mount /api/events with authenticateToken (S3 Task 3.2)"
```

---

## Task 3.3: Cleanup job (`setInterval`) — TDD

**Files:**

- Create: `server/services/event-bus/cleanup.ts`
- Create: `server/services/event-bus/__tests__/cleanup.test.ts`
- Create: `server/__tests__/regressions/event-bus-cleanup.test.ts`
- Modify: `server/services/event-bus/index.ts` (export `runEventCleanup`, `startEventCleanupInterval`)
- Modify: `server/index.ts` (call `startEventCleanupInterval()` once on boot)

⚠️ **Spec-vs-code:** spec §8.2 originally suggested scheduler-handler approach. The real scheduler API has no system-handler dispatcher, so per spec's own fallback ("decided at plan time") we use a `setInterval` that runs at boot and every 24h.

- [ ] **Step 1: Write the failing unit test**

```ts
// server/services/event-bus/__tests__/cleanup.test.ts
import { db } from '@server/database/connection';
import { runEventCleanup } from '../cleanup';

describe('runEventCleanup', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM events').run();
  });

  it('deletes rows older than retentionDays and keeps newer rows', () => {
    const now = Date.now();
    const day = 86_400_000;
    // 100d old → delete
    db.prepare(
      "INSERT INTO events (source, event_type, created_at) VALUES ('harness', 'old', ?)"
    ).run(now - 100 * day);
    // 89d old → keep
    db.prepare(
      "INSERT INTO events (source, event_type, created_at) VALUES ('harness', 'young', ?)"
    ).run(now - 89 * day);

    const result = runEventCleanup(90);
    expect(result.deleted).toBe(1);

    const remaining = db.prepare('SELECT event_type FROM events').all() as Array<{
      event_type: string;
    }>;
    expect(remaining.map((r) => r.event_type)).toEqual(['young']);
  });

  it('deletes exactly the rows at the boundary (older than now - retention*day)', () => {
    const now = Date.now();
    const day = 86_400_000;
    const cutoff = now - 90 * day;
    db.prepare(
      "INSERT INTO events (source, event_type, created_at) VALUES ('harness', 'boundary-older', ?)"
    ).run(cutoff - 1);
    db.prepare(
      "INSERT INTO events (source, event_type, created_at) VALUES ('harness', 'boundary-equal', ?)"
    ).run(cutoff);

    const result = runEventCleanup(90);
    expect(result.deleted).toBe(1);
    const rest = db.prepare('SELECT event_type FROM events').all() as Array<{ event_type: string }>;
    expect(rest.map((r) => r.event_type)).toEqual(['boundary-equal']);
  });

  it('returns deleted=0 on empty table', () => {
    expect(runEventCleanup(90).deleted).toBe(0);
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx jest server/services/event-bus/__tests__/cleanup.test.ts`
Expected: FAIL — `Cannot find module '../cleanup'`

- [ ] **Step 3: Implement `cleanup.ts`**

```ts
// server/services/event-bus/cleanup.ts
import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export function runEventCleanup(retentionDays = 90): { deleted: number } {
  const cutoff = Date.now() - retentionDays * 86_400_000;
  try {
    const result = db.prepare('DELETE FROM events WHERE created_at < ?').run(cutoff) as {
      changes: number;
    };
    log.info('event-bus cleanup', { retentionDays, cutoff, deleted: result.changes });
    return { deleted: result.changes };
  } catch (err) {
    log.error('event-bus cleanup failed', { err: err as Error, retentionDays });
    return { deleted: 0 };
  }
}

let intervalHandle: NodeJS.Timeout | null = null;

/**
 * Start the daily cleanup loop. Idempotent: calling multiple times is a no-op
 * after the first call. Runs once immediately, then every 24h.
 */
export function startEventCleanupInterval(retentionDays = 90): void {
  if (intervalHandle) return;
  runEventCleanup(retentionDays);
  intervalHandle = setInterval(
    () => {
      runEventCleanup(retentionDays);
    },
    24 * 60 * 60 * 1000
  );
  // Allow process exit even if this timer is the only thing keeping it alive.
  intervalHandle.unref?.();
  log.info('event-bus cleanup interval started', { retentionDays });
}

export function stopEventCleanupInterval(): void {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}
```

- [ ] **Step 4: Update `index.ts` exports**

In `server/services/event-bus/index.ts`, add:

```ts
export { runEventCleanup, startEventCleanupInterval, stopEventCleanupInterval } from './cleanup';
```

- [ ] **Step 5: Run unit test**

Run: `npx jest server/services/event-bus/__tests__/cleanup.test.ts`
Expected: PASS — 3 tests

- [ ] **Step 6: Write the integration regression test**

```ts
// server/__tests__/regressions/event-bus-cleanup.test.ts
import { db } from '@server/database/connection';
import {
  runEventCleanup,
  startEventCleanupInterval,
  stopEventCleanupInterval,
} from '@server/services/event-bus';

describe('regression: event-bus cleanup loop', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM events').run();
  });

  afterEach(() => {
    stopEventCleanupInterval();
  });

  it('startEventCleanupInterval runs cleanup immediately', () => {
    const day = 86_400_000;
    db.prepare(
      "INSERT INTO events (source, event_type, created_at) VALUES ('harness', 'old', ?)"
    ).run(Date.now() - 200 * day);

    startEventCleanupInterval(90);
    const remaining = db.prepare('SELECT COUNT(*) AS c FROM events').get() as { c: number };
    expect(remaining.c).toBe(0);
  });

  it('runEventCleanup is callable directly and idempotent on repeated calls', () => {
    runEventCleanup(90);
    expect(runEventCleanup(90).deleted).toBe(0);
  });
});
```

- [ ] **Step 7: Wire startup in `server/index.ts`**

Locate the area where other services are started during server boot. Add:

```ts
import { startEventCleanupInterval } from '@server/services/event-bus';

// ... near other "started on boot" calls
startEventCleanupInterval(90);
```

(If a config-driven retention is desired later, read from `app_config` here — for now hard-code 90 per spec.)

- [ ] **Step 8: Run tests**

Run: `npx jest server/__tests__/regressions/event-bus-cleanup.test.ts`
Expected: PASS — 2 tests

- [ ] **Step 9: Commit**

```bash
git add server/services/event-bus/cleanup.ts server/services/event-bus/index.ts server/services/event-bus/__tests__/cleanup.test.ts server/__tests__/regressions/event-bus-cleanup.test.ts server/index.ts
git commit -m "feat(event-bus): 90d cleanup setInterval + boot wiring (S3 Task 3.3)"
```

---

## Task 3.4: Full quality check + smoke

**Files:**

- (none modified)

- [ ] **Step 1: Full quality gate**

Run: `npm run check`
Expected: PASS (typecheck + lint + format clean)

- [ ] **Step 2: Full event-bus test suite**

Run: `npx jest server/services/event-bus/__tests__/ server/__tests__/regressions/event-bus-`
Expected: PASS — all unit + regression tests

- [ ] **Step 3: Smoke 1 — harness event surfaces in HTTP**

Restart worktree dev server: `npm run dev:stop && npm run dev:start`

Trigger any harness action that fires `harnessDb.createEvent` (e.g. create a PGE feature_list via the UI or `ccui_action({ action: 'fl_create', ... })`). Then:

```bash
curl -sH "Authorization: Bearer <token>" 'http://localhost:<worktree-port>/api/events?sources=harness&limit=5' | jq .
```

Expected: at least one event with `source=harness` and a matching `event_type`.

- [ ] **Step 4: Smoke 2 — TodoWrite surfaces**

Have a child session run TodoWrite (any small task with a multi-step todo). Then:

```bash
curl -sH "Authorization: Bearer <token>" 'http://localhost:<worktree-port>/api/events?sources=tasks&limit=10' | jq '.events[].event_type'
```

Expected: `todo_created`, possibly `todo_in_progress` / `todo_completed`.

- [ ] **Step 5: Smoke 3 — master_messages surfaces**

```bash
ccui_action({
  action: 'send_msg',
  params: { project_path: '<worktree>', app_session_id: '<some session>', message: 'ping' }
})
```

(Or any other action that inserts a master_message.) Then:

```bash
curl -sH "Authorization: Bearer <token>" 'http://localhost:<worktree-port>/api/events?sources=messages&limit=5' | jq .
```

Expected: a `message_created` row.

- [ ] **Step 6: Smoke 4 — live subscribe**

Write a tiny scratch script `/tmp/sub.mjs`:

```js
import { subscribe } from '/Users/dingfei/Sources/claudecodeui/.worktrees/conductor-s3-event-bus/server/services/event-bus/index.ts';
const sub = subscribe({}, (e) => console.log(e.id, e.source, e.event_type));
setTimeout(() => {
  sub.unsubscribe();
  process.exit(0);
}, 60000);
```

(Easier alternative: import via tsx and run inside the dev server's REPL or add a one-shot debug route. If running standalone tsx is awkward, this smoke is OPTIONAL since `subscribe.test.ts` already covers backfill+live deterministically.)

Trigger UI events for 30 seconds and confirm console prints them in real time.

- [ ] **Step 7: Commit the verification record (if any local script created)**

If you created throwaway scripts, remove them. No commit needed if no files changed.

```bash
git status   # should be clean
```

---

# Merge-ready Checklist (spec §14)

Before declaring the sprint done and asking for merge:

- [ ] `events` DDL present in both `init.sql` and `connection.ts` runtime migration; verified idempotent (restart twice, no error)
- [ ] All 6 source hooks wired; their regression tests pass:
  - [ ] `event-bus-harness-double-write.test.ts`
  - [ ] `event-bus-scheduler-job-lifecycle.test.ts`
  - [ ] `event-bus-tasks-status-transition.test.ts`
  - [ ] `event-bus-messages-double-write.test.ts`
  - [ ] `event-bus-session-lifecycle.test.ts`
  - [ ] `event-bus-feature-status-changed.test.ts`
- [ ] subscribe SDK unit tests all green (backfill, live, filters, unsubscribe, AbortSignal, cursor)
- [ ] concurrent + isolation tests green
- [ ] `GET /api/events` route tests green + manual curl behind auth confirmed
- [ ] Cleanup unit + regression tests green; `startEventCleanupInterval` called on boot
- [ ] `npm run check` clean
- [ ] Smoke 1–3 confirmed live in worktree dev server (smoke 4 optional)
- [ ] No code in main worktree touched
- [ ] Plan deviations (if any) reported to parent before merge

---

## Self-Review Notes

1. **Spec coverage**: §2.1 in-scope items are mapped — DDL (1.2), 6 source hooks (Phase 2), SDK (1.4-1.6), `GET /api/events` (3.1-3.2), cleanup (3.3), unit/concurrent/cleanup tests (1.4, 1.5, 1.6, 3.3), regressions (Phase 2 + 3.3).
2. **Placeholder scan**: no TBDs; all test code is concrete; all paths absolute relative to repo root.
3. **Type consistency**: `EventRow`, `EventSource`, `NewEvent`, `SubscribeOptions`, `Subscription` are defined in Task 1.1 and used unchanged downstream. `emitEvent` returns `EventRow` in 1.4 and is consumed as such everywhere.
4. **Naming**: `emitEvent` / `subscribe` / `runEventCleanup` / `startEventCleanupInterval` / `stopEventCleanupInterval` consistent across phases.
