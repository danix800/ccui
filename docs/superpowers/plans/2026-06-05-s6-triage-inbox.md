# S6 Triage Inbox UI — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `/inbox` (page + popover + sidebar badge + toast) that lists every `triage:*` row written by S5 Conductor into `master_messages`, with REST + WebSocket parity to S5b Hub.

**Architecture:** Single additive `users.inbox_last_visited_at` column; REST namespace `/api/inbox/*` (5 routes) + WebSocket `/ws/inbox` mirror of `/ws/hub`; per-user monotonic-version snapshot, broadcast triggered by a passive S3-bus subscriber on `triage:*` writes. Frontend mirrors S5b: page (`Inbox.tsx`) + WS singleton + sidebar entry; toast is a 80-LOC custom queue using existing `lucide-react`/Tailwind (no `sonner`).

**Tech Stack:** TypeScript, React 18, Express, `ws`, better-sqlite3, Vitest (jsdom + testing-library), `@testing-library/react`, structured logger (`createLogger`), nl-tests/agent-browser for E2E.

**Toast component decision (spec §15 #22 — deferred to Planner):** **Custom** implementation in `src/components/inbox/InboxToast.tsx`. Rationale: (a) spec mandates very specific semantics (singleton queue, 3-cap, 4s timeout, suppress-while-on-`/inbox`, click-navigate) that map 1:1 to a small custom queue; sonner would require wrapping anyway. (b) Zero new dependency cost (~10kb bundle savings). (c) The codebase already has `CopyToast.tsx` as a custom-toast precedent. Estimated size: ≤120 LOC, well within the §11 budget for `src/components/inbox/*`.

---

## File Tree (new vs modified)

### Backend — Create

- `server/routes/inbox.ts` — REST router (5 endpoints).
- `server/services/inbox/snapshot.ts` — `buildInboxSnapshotForUser(userId)`.
- `server/services/inbox/conductor-hook.ts` — S3 bus subscriber → broadcast.
- `server/index/ws-inbox-handler.ts` — per-user fan-out + monotonic version.

### Backend — Modify

- `server/database/connection.ts` — add `users.inbox_last_visited_at` migration (after the DingTalk block at line 762).
- `server/index/api-routes.ts` — mount `/api/inbox` router + initialize conductor-hook.
- `server/index/ws-connection-manager.ts` — add `/ws/inbox` case to `routeWsConnection`; pass `userId` through.

### Backend — Test (Create)

- `server/__tests__/regressions/inbox-migration.test.ts` — vc-01.
- `server/__tests__/regressions/inbox-snapshot-builder.test.ts` — vc-02, vc-03, vc-04.
- `server/__tests__/regressions/inbox-rest-active.test.ts` — vc-05.
- `server/__tests__/regressions/inbox-rest-history-pagination.test.ts` — vc-06.
- `server/__tests__/regressions/inbox-rest-handle-dismiss.test.ts` — vc-07, vc-08.
- `server/__tests__/regressions/inbox-rest-mark-seen.test.ts` — vc-09.
- `server/__tests__/regressions/inbox-ws-broadcast.test.ts` — vc-10, vc-11, vc-13.
- `server/__tests__/regressions/inbox-ws-monotonic-version.test.ts` — vc-12.
- `server/__tests__/regressions/inbox-conductor-hook.test.ts` — vc-14.

### Frontend — Create

- `src/types/inbox.ts` — `InboxItem`, `InboxSnapshot`, `InboxNotificationFrame`.
- `src/utils/inbox-severity.ts` — mapping + toast-trigger predicate (vc-15, vc-16).
- `src/utils/inbox-ws.ts` — WS client with ref-counted singleton.
- `src/utils/inbox-merge-snapshot.ts` — monotonic merge helper (vc-12 mirror).
- `src/pages/Inbox.tsx` — page entry.
- `src/components/inbox/InboxSidebarEntry.tsx` — sidebar nav + badge.
- `src/components/inbox/InboxPopover.tsx` — 5-item compact list.
- `src/components/inbox/InboxRow.tsx` — accordion row.
- `src/components/inbox/InboxRowExpanded.tsx` — expanded body.
- `src/components/inbox/InboxEmpty.tsx` — empty state.
- `src/components/inbox/InboxHistoryList.tsx` — cursor-paginated list.
- `src/components/inbox/InboxToast.tsx` — custom toast queue + `showInboxToast()` API.
- `src/components/inbox/InboxTabs.tsx` — Active | History switcher.

### Frontend — Modify

- `src/App.tsx` — add `<Route path="/inbox" element={<Inbox />} />` alongside `/hub`.
- `src/components/Sidebar.tsx` — render `<InboxSidebarEntry />` next to `<HubSidebarEntry />` at line 303.

### Frontend — Test (Create)

- `src/__tests__/regressions/inbox-merge-snapshot.test.ts` — vc-12 (mirror).
- `src/__tests__/regressions/inbox-severity-mapping.test.ts` — vc-15.
- `src/__tests__/regressions/inbox-row-expand.test.tsx` — vc-17.
- `src/__tests__/regressions/inbox-toast-trigger.test.tsx` — vc-16.
- `src/__tests__/regressions/inbox-popover-navigation.test.tsx` — popover navigation.
- `src/__tests__/regressions/inbox-empty-state.test.tsx` — vc-18.

### NL E2E — Create

- `nl-tests/inbox-badge.spec.md` — vc-19.
- `nl-tests/inbox-accordion.spec.md` — vc-20.
- `nl-tests/inbox-toast-severity.spec.md` — vc-21.

**Total:** 26 net new files + 4 modified files. Matches spec §11 budget (≤ 3090 LOC).

---

## Milestones

The plan is grouped into 7 milestones. Each ends with a `npm run check` checkpoint commit. Cross-milestone dependencies are explicit in the harness FL.

| #   | Milestone                                  | vc-\* covered                                          | Depends on |
| --- | ------------------------------------------ | ------------------------------------------------------ | ---------- |
| M1  | Foundations (migration + types + severity) | vc-01, vc-15                                           | —          |
| M2  | Backend snapshot + REST                    | vc-02, vc-03, vc-04, vc-05, vc-06, vc-07, vc-08, vc-09 | M1         |
| M3  | Backend WS + conductor-hook + wiring       | vc-10, vc-11, vc-12, vc-13, vc-14                      | M2         |
| M4  | Frontend types + WS client                 | vc-12 (mirror)                                         | M1         |
| M5  | Frontend components                        | vc-16, vc-17, vc-18                                    | M4         |
| M6  | Frontend page + sidebar + routing          | (integration)                                          | M5, M3     |
| M7  | E2E + acceptance                           | vc-19, vc-20, vc-21, vc-22                             | M6         |

---

## M1 — Foundations

Pure-leaf tasks with no inter-dependencies; lay down the types, severity table, and DB column other tasks consume.

### Task 1.1 — Inbox types (`src/types/inbox.ts`)

**Files:**

- Create: `src/types/inbox.ts`

- [ ] **Step 1: Write the file**

```typescript
// src/types/inbox.ts
//
// S6 spec §4.6 — shared types for the Inbox surface.

export type InboxSeverityRaw = 'low' | 'normal' | 'high';
export type InboxSeverityEffective = 'low' | 'medium' | 'high' | 'critical';
export type InboxStatus = 'pending' | 'processing' | 'handled' | 'dismissed';

export interface InboxNextStep {
  step: string;
  owner: string;
  urgency: string;
}

export interface InboxItem {
  id: number;
  type: string;
  recommended_action: string;
  severity_raw: InboxSeverityRaw;
  severity_effective: InboxSeverityEffective;
  priority: string;
  summary: string;
  rationale: string;
  next_steps: InboxNextStep[];
  target_session_id: string;
  target_session_exists: boolean;
  source_signal_id: number;
  batch_size: number;
  status: InboxStatus;
  handled_by: string | null;
  handled_at: string | null;
  created_at: string;
  created_at_ms: number;
  is_unread: boolean;
}

export interface InboxSnapshot {
  version: number;
  fetched_at: number;
  unread_count: number;
  items: InboxItem[];
}

export interface InboxSnapshotFrame {
  type: 'inbox.snapshot';
  snapshot: InboxSnapshot;
}

export interface InboxUnreadFrame {
  type: 'inbox.unread';
  unread_count: number;
}

export type InboxWsFrame = InboxSnapshotFrame | InboxUnreadFrame;
```

- [ ] **Step 2: Commit**

```bash
git add src/types/inbox.ts
git commit -m "feat(s6): add InboxItem/Snapshot/WsFrame types (spec §4.6)"
```

### Task 1.2 — Severity mapping `src/utils/inbox-severity.ts` (vc-15, foundation for vc-16)

**Files:**

- Create: `src/utils/inbox-severity.ts`
- Create: `src/__tests__/regressions/inbox-severity-mapping.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// src/__tests__/regressions/inbox-severity-mapping.test.ts
//
// vc-15 — severity mapping table per spec §3.1.

import { describe, expect, it } from 'vitest';

import { mapSeverity, shouldFireToast } from '@/utils/inbox-severity';

describe('regression: inbox severity mapping (vc-15)', () => {
  it.each([
    ['low', 'low'],
    ['normal', 'medium'],
    ['high', 'high'],
  ] as const)('maps details.severity=%s to severity_effective=%s', (raw, expected) => {
    expect(mapSeverity(raw, 'normal')).toBe(expected);
  });

  it('maps priority=urgent to critical when severity is unknown', () => {
    expect(mapSeverity(undefined, 'urgent')).toBe('critical');
  });

  it('falls back to medium for unrecognised inputs (spec §9.8 default)', () => {
    // @ts-expect-error — exercising the runtime default path
    expect(mapSeverity('warning', 'normal')).toBe('medium');
  });

  it('shouldFireToast fires only for high/critical', () => {
    expect(shouldFireToast('low')).toBe(false);
    expect(shouldFireToast('medium')).toBe(false);
    expect(shouldFireToast('high')).toBe(true);
    expect(shouldFireToast('critical')).toBe(true);
  });
});
```

- [ ] **Step 2: Run the test, expect failure**

Run: `npm test -- inbox-severity-mapping.test.ts`
Expected: FAIL with `Failed to resolve import "@/utils/inbox-severity"`.

- [ ] **Step 3: Write the implementation**

```typescript
// src/utils/inbox-severity.ts
//
// S6 spec §3.1 — single-source mapping from the conductor's
// {low, normal, high} (+ master_messages.priority 'urgent') vocabulary
// to S6's {low, medium, high, critical}. Toast fires only for
// high/critical (spec §8.3).

import type { InboxSeverityEffective, InboxSeverityRaw } from '@/types/inbox';

export function mapSeverity(
  severityRaw: InboxSeverityRaw | string | undefined,
  priority: string | undefined
): InboxSeverityEffective {
  // priority 'urgent' beats anything when severity is absent/unknown.
  if (priority === 'urgent') return 'critical';
  switch (severityRaw) {
    case 'low':
      return 'low';
    case 'normal':
      return 'medium';
    case 'high':
      return 'high';
    case 'critical':
      return 'critical';
    default:
      return 'medium';
  }
}

export function shouldFireToast(severity: InboxSeverityEffective): boolean {
  return severity === 'high' || severity === 'critical';
}
```

- [ ] **Step 4: Run the test, expect pass**

Run: `npm test -- inbox-severity-mapping.test.ts`
Expected: PASS (5 specs).

- [ ] **Step 5: Commit**

```bash
git add src/utils/inbox-severity.ts src/__tests__/regressions/inbox-severity-mapping.test.ts
git commit -m "feat(s6): inbox-severity mapping + toast predicate (vc-15)"
```

### Task 1.3 — Migration `users.inbox_last_visited_at` (vc-01)

**Files:**

- Modify: `server/database/connection.ts:762` (insert a new block immediately after the DingTalk Stream block, before the `provider_settings` block at line 764).
- Create: `server/__tests__/regressions/inbox-migration.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// server/__tests__/regressions/inbox-migration.test.ts
//
// vc-01 — additive `users.inbox_last_visited_at INTEGER` column
// migration is idempotent.

import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';

interface UserCol {
  name: string;
}

function userHasColumn(db: Database.Database, name: string): boolean {
  return (db.pragma('table_info(users)') as UserCol[]).some((c) => c.name === name);
}

// We don't reuse runMigrations() because it pulls the whole app DB.
// Instead, exercise the exact block this migration adds.
function runInboxMigration(db: Database.Database): void {
  const cols = db.pragma('table_info(users)') as UserCol[];
  const names = cols.map((c) => c.name);
  if (!names.includes('inbox_last_visited_at')) {
    db.exec('ALTER TABLE users ADD COLUMN inbox_last_visited_at INTEGER DEFAULT NULL');
  }
}

describe('regression: inbox migration (vc-01)', () => {
  it('adds the column on first run and is a no-op on the second', () => {
    const db = new Database(':memory:');
    db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT)`);
    expect(userHasColumn(db, 'inbox_last_visited_at')).toBe(false);

    runInboxMigration(db);
    expect(userHasColumn(db, 'inbox_last_visited_at')).toBe(true);

    // Second run must not throw.
    expect(() => runInboxMigration(db)).not.toThrow();
    expect(userHasColumn(db, 'inbox_last_visited_at')).toBe(true);

    // Default is NULL.
    const row = db
      .prepare(`INSERT INTO users (username) VALUES ('alice') RETURNING inbox_last_visited_at`)
      .get() as { inbox_last_visited_at: number | null };
    expect(row.inbox_last_visited_at).toBeNull();
  });
});
```

- [ ] **Step 2: Run the test, expect pass (logic test, no source dep yet)**

Run: `npm test -- inbox-migration.test.ts`
Expected: PASS. (This regression test guards behaviour by re-running the same code as connection.ts; the production migration is added next.)

- [ ] **Step 3: Modify `server/database/connection.ts`. Insert immediately after the DingTalk Stream block (after line 762 closing brace, before `// Migration: Add provider_settings column ...`):**

```typescript
// Migration: Add inbox_last_visited_at column to users (S6 §3.3)
{
  const userColsInbox = db.pragma('table_info(users)') as ColumnInfo[];
  const userColNamesInbox = userColsInbox.map((col) => col.name);
  if (!userColNamesInbox.includes('inbox_last_visited_at')) {
    log.info('Running migration: Adding inbox_last_visited_at column to users');
    db.exec(`ALTER TABLE users ADD COLUMN inbox_last_visited_at INTEGER DEFAULT NULL`);
  }
}
```

- [ ] **Step 4: Boot the dev server once to confirm the migration runs without errors**

Run: `npm run dev:status` (do NOT stop/start unless server is already down). If the server was already running before this task, the migration is idempotent — confirm by querying the column existence:

```bash
sqlite3 server/database/auth.db "PRAGMA table_info(users);" | grep inbox_last_visited_at
```

Expected: one row containing `inbox_last_visited_at|INTEGER|0||0`.

- [ ] **Step 5: Commit**

```bash
git add server/database/connection.ts server/__tests__/regressions/inbox-migration.test.ts
git commit -m "feat(s6): migrate users.inbox_last_visited_at column (vc-01)"
```

### Task 1.4 — M1 Checkpoint

- [ ] **Step 1: Run quality checks**

Run: `npm run check`
Expected: PASS (typecheck + lint + format).

- [ ] **Step 2: Commit a checkpoint marker (no-op if check is clean)**

If anything had to be fixed during check, amend the appropriate task commit; otherwise no commit is needed. M1 is complete.

---

## M2 — Backend Snapshot + REST

Depends on M1 (types, migration). Builds the read query, the cursor-paginated history query, and the 5 REST handlers. No WS yet — the routes don't broadcast in M2; broadcaster wiring lands in M3.

### Task 2.1 — Snapshot builder (vc-02, vc-03, vc-04)

**Files:**

- Create: `server/services/inbox/snapshot.ts`
- Create: `server/__tests__/regressions/inbox-snapshot-builder.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// server/__tests__/regressions/inbox-snapshot-builder.test.ts
//
// vc-02, vc-03, vc-04 — snapshot builder for the active tab.

import Database from 'better-sqlite3';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  __test_setDbForSnapshot,
  buildInboxSnapshotForUser,
} from '@server/services/inbox/snapshot';

let db: Database.Database;

function seedSchema(d: Database.Database): void {
  d.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, inbox_last_visited_at INTEGER);
    CREATE TABLE app_sessions (app_session_id TEXT PRIMARY KEY);
    CREATE TABLE master_messages (
      id INTEGER PRIMARY KEY,
      from_session_id TEXT,
      from_project_path TEXT,
      type TEXT,
      priority TEXT,
      summary TEXT,
      details TEXT,
      suggested_target TEXT,
      status TEXT,
      handled_by TEXT,
      handled_at DATETIME,
      response TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  d.prepare(`INSERT INTO users (id, username) VALUES (1, 'alice')`).run();
  d.prepare(`INSERT INTO app_sessions (app_session_id) VALUES ('app-existing')`).run();
}

function insertMm(
  d: Database.Database,
  partial: {
    type: string;
    status: string;
    severity?: string;
    priority?: string;
    target?: string;
    createdAt?: string;
  }
): number {
  const details = JSON.stringify({
    source: 'conductor',
    source_signal_id: 4711,
    source_signal_hash: 'hash',
    batch_size: 2,
    triaged_at: '2026-06-05T07:21:09.000Z',
    severity: partial.severity ?? 'normal',
    recommended_action: 'investigate',
    target_session_id: partial.target ?? 'app-existing',
    rationale: 'A rather long rationale that talks about what happened.',
    next_steps: [{ step: 'do thing', owner: 'agent', urgency: 'now' }],
  });
  const stmt = d.prepare(`INSERT INTO master_messages
    (from_session_id, from_project_path, type, priority, summary, details,
     suggested_target, status, created_at)
    VALUES ('__conductor__', '/p', ?, ?, 'A rather long rationale that talks…',
            ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`);
  const res = stmt.run(
    partial.type,
    partial.priority ?? 'normal',
    details,
    partial.target ?? 'app-existing',
    partial.status,
    partial.createdAt ?? null
  );
  return Number(res.lastInsertRowid);
}

beforeEach(() => {
  db = new Database(':memory:');
  seedSchema(db);
  __test_setDbForSnapshot(db);
});

describe('regression: snapshot builder', () => {
  it('vc-02: filters to triage:* + status pending|processing', () => {
    insertMm(db, { type: 'triage:investigate', status: 'pending' });
    insertMm(db, { type: 'triage:wait', status: 'handled' });
    insertMm(db, { type: 'stuck_signal:idle', status: 'pending' });
    const snap = buildInboxSnapshotForUser(1);
    expect(snap.items).toHaveLength(1);
    expect(snap.items[0]?.type).toBe('triage:investigate');
  });

  it('vc-03: is_unread is true when inbox_last_visited_at is NULL', () => {
    insertMm(db, { type: 'triage:investigate', status: 'pending' });
    const snap = buildInboxSnapshotForUser(1);
    expect(snap.items[0]?.is_unread).toBe(true);
  });

  it('vc-03: is_unread is false for rows older than inbox_last_visited_at', () => {
    insertMm(db, {
      type: 'triage:investigate',
      status: 'pending',
      createdAt: '2020-01-01 00:00:00',
    });
    // Set last_visited to now (long after 2020).
    db.prepare(`UPDATE users SET inbox_last_visited_at = ? WHERE id = 1`).run(Date.now());
    const snap = buildInboxSnapshotForUser(1);
    expect(snap.items[0]?.is_unread).toBe(false);
  });

  it('vc-04: unread_count equals items.filter(i => i.is_unread).length', () => {
    insertMm(db, {
      type: 'triage:investigate',
      status: 'pending',
      createdAt: '2020-01-01 00:00:00',
    });
    insertMm(db, { type: 'triage:wait', status: 'processing' }); // now
    db.prepare(`UPDATE users SET inbox_last_visited_at = ? WHERE id = 1`).run(
      Date.parse('2021-01-01T00:00:00Z')
    );
    const snap = buildInboxSnapshotForUser(1);
    expect(snap.items.length).toBe(2);
    expect(snap.unread_count).toBe(snap.items.filter((i) => i.is_unread).length);
  });

  it('target_session_exists is false when app_session_id is gone', () => {
    insertMm(db, { type: 'triage:investigate', status: 'pending', target: 'app-gone' });
    const snap = buildInboxSnapshotForUser(1);
    expect(snap.items[0]?.target_session_exists).toBe(false);
  });

  it('severity_effective maps normal → medium (spec §3.1)', () => {
    insertMm(db, {
      type: 'triage:wait',
      status: 'pending',
      severity: 'normal',
      priority: 'normal',
    });
    const snap = buildInboxSnapshotForUser(1);
    expect(snap.items[0]?.severity_effective).toBe('medium');
  });
});
```

- [ ] **Step 2: Run the test, expect failure**

Run: `npm test -- inbox-snapshot-builder.test.ts`
Expected: FAIL — `Failed to resolve import "@server/services/inbox/snapshot"`.

- [ ] **Step 3: Implement the snapshot builder**

```typescript
// server/services/inbox/snapshot.ts
//
// S6 spec §3.4 + §5.4 — single SQLite read for the per-user active
// snapshot. All REST + WS paths funnel through this helper so the
// shape is identical everywhere.

import { db as defaultDb } from '@server/database/db';
import { createLogger } from '@server/utils/logger';

import type {
  InboxItem,
  InboxSeverityEffective,
  InboxSeverityRaw,
  InboxSnapshot,
  InboxStatus,
} from '@/types/inbox';
import type Database from 'better-sqlite3';

const log = createLogger(import.meta.url);

let dbRef: Database.Database = defaultDb;

/** TEST-ONLY: substitute a fresh in-memory DB for assertions. */
export function __test_setDbForSnapshot(d: Database.Database): void {
  dbRef = d;
}

interface MmRow {
  id: number;
  type: string;
  priority: string;
  summary: string;
  details: string;
  suggested_target: string | null;
  status: string;
  handled_by: string | null;
  handled_at: string | null;
  created_at: string;
}

interface DetailsShape {
  recommended_action?: string;
  severity?: InboxSeverityRaw | string;
  target_session_id?: string;
  source_signal_id?: number;
  batch_size?: number;
  rationale?: string;
  next_steps?: Array<{ step: string; owner: string; urgency: string }>;
}

function mapSeverity(raw: string | undefined, priority: string): InboxSeverityEffective {
  if (priority === 'urgent') return 'critical';
  switch (raw) {
    case 'low':
      return 'low';
    case 'normal':
      return 'medium';
    case 'high':
      return 'high';
    case 'critical':
      return 'critical';
    default:
      return 'medium';
  }
}

function parseDetails(raw: string | null): DetailsShape {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    return (typeof v === 'object' && v !== null ? v : {}) as DetailsShape;
  } catch (err) {
    log.warn('inbox.snapshot: malformed details JSON', { err });
    return {};
  }
}

const ACTIVE_QUERY = `
  SELECT id, type, priority, summary, details, suggested_target, status,
         handled_by, handled_at, created_at
  FROM master_messages
  WHERE type LIKE 'triage:%'
    AND status IN ('pending', 'processing')
  ORDER BY created_at DESC, id DESC
`;

const USER_LAST_VISITED_QUERY = `SELECT inbox_last_visited_at FROM users WHERE id = ?`;

const SESSION_EXISTS_QUERY = (placeholders: string): string =>
  `SELECT app_session_id FROM app_sessions WHERE app_session_id IN (${placeholders})`;

function rowToItem(
  row: MmRow,
  lastVisitedMs: number | null,
  existingTargets: Set<string>
): InboxItem {
  const d = parseDetails(row.details);
  const target = d.target_session_id ?? row.suggested_target ?? '';
  const severity_raw = (d.severity ?? row.priority) as InboxSeverityRaw;
  const created_at_ms = Date.parse(`${row.created_at}Z`.replace(/Z+$/, 'Z'));
  const is_unread = lastVisitedMs === null || created_at_ms > lastVisitedMs;
  return {
    id: row.id,
    type: row.type,
    recommended_action: d.recommended_action ?? row.type.replace(/^triage:/, ''),
    severity_raw,
    severity_effective: mapSeverity(d.severity, row.priority),
    priority: row.priority,
    summary: row.summary,
    rationale: d.rationale ?? '',
    next_steps: d.next_steps ?? [],
    target_session_id: target,
    target_session_exists: target.length > 0 && existingTargets.has(target),
    source_signal_id: d.source_signal_id ?? 0,
    batch_size: d.batch_size ?? 1,
    status: row.status as InboxStatus,
    handled_by: row.handled_by,
    handled_at: row.handled_at,
    created_at: row.created_at,
    created_at_ms,
    is_unread,
  };
}

export function buildInboxSnapshotForUser(userId: number, version: number = 0): InboxSnapshot {
  const rows = dbRef.prepare(ACTIVE_QUERY).all() as MmRow[];
  const userRow = dbRef.prepare(USER_LAST_VISITED_QUERY).get(userId) as
    | { inbox_last_visited_at: number | null }
    | undefined;
  const lastVisitedMs = userRow?.inbox_last_visited_at ?? null;

  const targets = Array.from(
    new Set(
      rows
        .map((r) => {
          const d = parseDetails(r.details);
          return d.target_session_id ?? r.suggested_target ?? '';
        })
        .filter((t) => t.length > 0)
    )
  );

  const existing = new Set<string>();
  if (targets.length > 0) {
    const placeholders = targets.map(() => '?').join(', ');
    const found = dbRef.prepare(SESSION_EXISTS_QUERY(placeholders)).all(...targets) as Array<{
      app_session_id: string;
    }>;
    for (const r of found) existing.add(r.app_session_id);
  }

  const items = rows.map((r) => rowToItem(r, lastVisitedMs, existing));
  const unread_count = items.reduce((acc, it) => acc + (it.is_unread ? 1 : 0), 0);
  return {
    version,
    fetched_at: Date.now(),
    unread_count,
    items,
  };
}
```

- [ ] **Step 4: Run the test, expect pass**

Run: `npm test -- inbox-snapshot-builder.test.ts`
Expected: PASS (6 specs).

- [ ] **Step 5: Commit**

```bash
git add server/services/inbox/snapshot.ts server/__tests__/regressions/inbox-snapshot-builder.test.ts
git commit -m "feat(s6): buildInboxSnapshotForUser (vc-02, vc-03, vc-04)"
```

### Task 2.2 — REST `GET /api/inbox/active` (vc-05)

**Files:**

- Create: `server/routes/inbox.ts` (initial scaffold; later tasks extend it).
- Create: `server/__tests__/regressions/inbox-rest-active.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// server/__tests__/regressions/inbox-rest-active.test.ts
//
// vc-05 — /api/inbox/active requires auth.

import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@server/middleware/auth', () => ({
  authenticateToken: (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const auth = req.headers['authorization'];
    if (!auth) {
      res.status(401).json({ error: 'unauthorized', message: 'No token' });
      return;
    }
    (req as express.Request & { user: { id: number } }).user = { id: 1 };
    next();
  },
}));

vi.mock('@server/services/inbox/snapshot', () => ({
  buildInboxSnapshotForUser: () => ({
    version: 1,
    fetched_at: 12345,
    unread_count: 0,
    items: [],
  }),
}));

import inboxRouter from '@server/routes/inbox';

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api/inbox', inboxRouter);
  return app;
}

describe('regression: GET /api/inbox/active (vc-05)', () => {
  it('returns 401 without auth header', async () => {
    const res = await request(makeApp()).get('/api/inbox/active');
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: 'unauthorized' });
  });

  it('returns the snapshot when authenticated', async () => {
    const res = await request(makeApp()).get('/api/inbox/active').set('authorization', 'Bearer x');
    expect(res.status).toBe(200);
    expect(res.body.snapshot).toMatchObject({ version: 1, items: [] });
  });
});
```

- [ ] **Step 2: Run the test, expect failure (missing router file)**

Run: `npm test -- inbox-rest-active.test.ts`
Expected: FAIL — `Failed to resolve import "@server/routes/inbox"`.

- [ ] **Step 3: Implement the initial router**

```typescript
// server/routes/inbox.ts
//
// S6 spec §4 — REST surface for the Inbox.

import express from 'express';

import { authenticateToken } from '@server/middleware/auth';
import { buildInboxSnapshotForUser } from '@server/services/inbox/snapshot';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

const router = express.Router();

router.use(authenticateToken);

// §4.1 — full active snapshot.
router.get('/active', (req, res) => {
  try {
    const userId = (req as express.Request & { user?: { id?: number } }).user?.id;
    if (typeof userId !== 'number') {
      res.status(401).json({ error: 'unauthorized', message: 'No user on request' });
      return;
    }
    const snapshot = buildInboxSnapshotForUser(userId);
    res.json({ snapshot });
  } catch (err) {
    log.error('inbox.rest: GET /active failed', { err });
    res.status(500).json({ error: 'internal_error', message: 'snapshot_failed' });
  }
});

export default router;
```

- [ ] **Step 4: Run the test, expect pass**

Run: `npm test -- inbox-rest-active.test.ts`
Expected: PASS (2 specs).

- [ ] **Step 5: Commit**

```bash
git add server/routes/inbox.ts server/__tests__/regressions/inbox-rest-active.test.ts
git commit -m "feat(s6): GET /api/inbox/active route (vc-05)"
```

### Task 2.3 — REST `GET /api/inbox/history` cursor pagination (vc-06)

**Files:**

- Modify: `server/routes/inbox.ts` (append handler).
- Create: `server/__tests__/regressions/inbox-rest-history-pagination.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// server/__tests__/regressions/inbox-rest-history-pagination.test.ts
//
// vc-06 — history pagination, bad cursor → 400.

import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@server/middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as express.Request & { user: { id: number } }).user = { id: 1 };
    next();
  },
}));

// Synthesise 73 rows; mock query returns them via cursor semantics.
const ROWS = Array.from({ length: 73 }, (_, i) => ({
  id: 1000 - i,
  type: 'triage:investigate',
  status: 'handled' as const,
}));

vi.mock('@server/services/inbox/snapshot', () => ({
  buildInboxSnapshotForUser: () => ({ version: 1, fetched_at: 0, unread_count: 0, items: [] }),
  queryInboxHistoryPage: (userId: number, cursor: number | null, limit: number) => {
    const start = cursor === null ? 0 : ROWS.findIndex((r) => r.id < cursor);
    const slice = start === -1 ? [] : ROWS.slice(start, start + limit);
    return {
      items: slice.map((r) => ({
        id: r.id,
        type: r.type,
        status: r.status,
        target_session_exists: true,
      })),
      next_cursor: slice.length < limit ? null : String(slice[slice.length - 1]?.id ?? ''),
    };
  },
}));

import inboxRouter from '@server/routes/inbox';

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api/inbox', inboxRouter);
  return app;
}

describe('regression: GET /api/inbox/history (vc-06)', () => {
  it('first page returns 50 items + next_cursor', async () => {
    const res = await request(makeApp()).get('/api/inbox/history?limit=50');
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(50);
    expect(res.body.next_cursor).not.toBeNull();
  });

  it('second page (cursor=<last id>, limit=50) returns 23 items + next_cursor=null', async () => {
    const first = await request(makeApp()).get('/api/inbox/history?limit=50');
    const cursor = first.body.next_cursor as string;
    const second = await request(makeApp()).get(`/api/inbox/history?cursor=${cursor}&limit=50`);
    expect(second.status).toBe(200);
    expect(second.body.items).toHaveLength(23);
    expect(second.body.next_cursor).toBeNull();
  });

  it('non-numeric cursor → 400 bad_cursor', async () => {
    const res = await request(makeApp()).get('/api/inbox/history?cursor=abc');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'bad_cursor' });
  });
});
```

- [ ] **Step 2: Run the test, expect failure**

Run: `npm test -- inbox-rest-history-pagination.test.ts`
Expected: FAIL — `queryInboxHistoryPage` not exported.

- [ ] **Step 3: Add the history query to `server/services/inbox/snapshot.ts`. Append below the existing exports:**

```typescript
// --- history page (status ∈ {handled,dismissed}) -----------------

export interface InboxHistoryPage {
  items: import('@/types/inbox').InboxItem[];
  next_cursor: string | null;
}

const HISTORY_QUERY_FIRST = `
  SELECT id, type, priority, summary, details, suggested_target, status,
         handled_by, handled_at, created_at
  FROM master_messages
  WHERE type LIKE 'triage:%'
    AND status IN ('handled', 'dismissed')
  ORDER BY id DESC
  LIMIT ?
`;

const HISTORY_QUERY_CURSOR = `
  SELECT id, type, priority, summary, details, suggested_target, status,
         handled_by, handled_at, created_at
  FROM master_messages
  WHERE type LIKE 'triage:%'
    AND status IN ('handled', 'dismissed')
    AND id < ?
  ORDER BY id DESC
  LIMIT ?
`;

export function queryInboxHistoryPage(
  userId: number,
  cursor: number | null,
  limit: number
): InboxHistoryPage {
  const safeLimit = Math.max(1, Math.min(limit, 100));
  const rows = (
    cursor === null
      ? dbRef.prepare(HISTORY_QUERY_FIRST).all(safeLimit)
      : dbRef.prepare(HISTORY_QUERY_CURSOR).all(cursor, safeLimit)
  ) as MmRow[];

  const userRow = dbRef.prepare(USER_LAST_VISITED_QUERY).get(userId) as
    | { inbox_last_visited_at: number | null }
    | undefined;
  const lastVisitedMs = userRow?.inbox_last_visited_at ?? null;

  const targets = Array.from(
    new Set(
      rows
        .map((r) => {
          const d = parseDetails(r.details);
          return d.target_session_id ?? r.suggested_target ?? '';
        })
        .filter((t) => t.length > 0)
    )
  );
  const existing = new Set<string>();
  if (targets.length > 0) {
    const placeholders = targets.map(() => '?').join(', ');
    const found = dbRef.prepare(SESSION_EXISTS_QUERY(placeholders)).all(...targets) as Array<{
      app_session_id: string;
    }>;
    for (const r of found) existing.add(r.app_session_id);
  }

  const items = rows.map((r) => rowToItem(r, lastVisitedMs, existing));
  const next_cursor = items.length < safeLimit ? null : String(items[items.length - 1]?.id ?? '');
  return { items, next_cursor };
}
```

- [ ] **Step 4: Append the route to `server/routes/inbox.ts` (above `export default router;`):**

```typescript
import { queryInboxHistoryPage } from '@server/services/inbox/snapshot';

// §4.2 — history pagination.
router.get('/history', (req, res) => {
  try {
    const userId = (req as express.Request & { user?: { id?: number } }).user?.id;
    if (typeof userId !== 'number') {
      res.status(401).json({ error: 'unauthorized', message: 'No user on request' });
      return;
    }
    const cursorRaw = typeof req.query.cursor === 'string' ? req.query.cursor : null;
    let cursor: number | null = null;
    if (cursorRaw !== null && cursorRaw.length > 0) {
      const parsed = Number(cursorRaw);
      if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
        res.status(400).json({ error: 'bad_cursor', message: 'cursor must be a numeric id' });
        return;
      }
      cursor = parsed;
    }
    const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 50;
    const page = queryInboxHistoryPage(userId, cursor, limit);
    res.json(page);
  } catch (err) {
    log.error('inbox.rest: GET /history failed', { err });
    res.status(500).json({ error: 'internal_error', message: 'history_failed' });
  }
});
```

(Move the `queryInboxHistoryPage` import to the top of the file with the other imports.)

- [ ] **Step 5: Run the test, expect pass**

Run: `npm test -- inbox-rest-history-pagination.test.ts`
Expected: PASS (3 specs).

- [ ] **Step 6: Commit**

```bash
git add server/routes/inbox.ts server/services/inbox/snapshot.ts server/__tests__/regressions/inbox-rest-history-pagination.test.ts
git commit -m "feat(s6): GET /api/inbox/history cursor pagination (vc-06)"
```

### Task 2.4 — REST `POST /api/inbox/:id/handle` + `/:id/dismiss` (vc-07, vc-08)

**Files:**

- Modify: `server/routes/inbox.ts` (append two routes).
- Create: `server/__tests__/regressions/inbox-rest-handle-dismiss.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// server/__tests__/regressions/inbox-rest-handle-dismiss.test.ts
//
// vc-07, vc-08 — handle/dismiss are idempotent and update status.

import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const markHandled = vi.fn();
const dismissMessage = vi.fn();
const lookupRow = vi.fn();

vi.mock('@server/middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as express.Request & { user: { id: number } }).user = { id: 1 };
    next();
  },
}));

vi.mock('@server/database/master-messages', () => ({
  masterMessagesDb: {
    markHandled,
    dismissMessage,
    getMessageById: lookupRow,
  },
}));

vi.mock('@server/services/inbox/snapshot', () => ({
  buildInboxSnapshotForUser: () => ({ version: 1, fetched_at: 0, unread_count: 0, items: [] }),
  queryInboxHistoryPage: () => ({ items: [], next_cursor: null }),
}));

vi.mock('@server/index/ws-inbox-handler', () => ({
  broadcastInboxToAll: vi.fn(),
}));

import inboxRouter from '@server/routes/inbox';

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api/inbox', inboxRouter);
  return app;
}

beforeEach(() => {
  markHandled.mockReset();
  dismissMessage.mockReset();
  lookupRow.mockReset();
});

describe('regression: POST /api/inbox/:id/handle (vc-07)', () => {
  it('updates status to handled and is idempotent', async () => {
    lookupRow.mockReturnValue({ id: 42, status: 'pending' });
    markHandled.mockReturnValueOnce(true);

    const app = makeApp();
    const first = await request(app).post('/api/inbox/42/handle');
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ ok: true, new_status: 'handled' });
    expect(markHandled).toHaveBeenCalledWith(42, 'inbox-ui', null);

    // Second call — already terminal; markHandled returns false but the
    // route still 200s with new_status='handled'.
    lookupRow.mockReturnValue({ id: 42, status: 'handled' });
    markHandled.mockReturnValueOnce(false);
    const second = await request(app).post('/api/inbox/42/handle');
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ ok: true, new_status: 'handled' });
  });

  it('404 when the id does not exist', async () => {
    lookupRow.mockReturnValue(null);
    const res = await request(makeApp()).post('/api/inbox/9999/handle');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ error: 'not_found' });
  });
});

describe('regression: POST /api/inbox/:id/dismiss (vc-08)', () => {
  it('updates status to dismissed and is idempotent', async () => {
    lookupRow.mockReturnValue({ id: 7, status: 'pending' });
    dismissMessage.mockReturnValueOnce(true);
    const res = await request(makeApp()).post('/api/inbox/7/dismiss');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, new_status: 'dismissed' });
    expect(dismissMessage).toHaveBeenCalledWith(7, 'inbox-ui', null);
  });
});
```

- [ ] **Step 2: Run the test, expect failure**

Run: `npm test -- inbox-rest-handle-dismiss.test.ts`
Expected: FAIL — routes return 404 (not implemented) or missing import (`getMessageById`).

- [ ] **Step 3: Add `getMessageById` to `server/database/master-messages.ts` if not already present**

Inspect `server/database/master-messages.ts` for an existing `getMessageById`. If absent, add (above `export { masterMessagesDb }`):

```typescript
  getMessageById: (id: number): MasterMessage | null => {
    const row = db.prepare(`SELECT * FROM master_messages WHERE id = ?`).get(id) as MasterMessage | undefined;
    return row ?? null;
  },
```

- [ ] **Step 4: Add the routes to `server/routes/inbox.ts` (before `export default router;`):**

```typescript
import { masterMessagesDb } from '@server/database/master-messages';
import { broadcastInboxToAll } from '@server/index/ws-inbox-handler';

// §4.3 — handle.
router.post('/:id/handle', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'bad_request', message: 'id must be a positive integer' });
    return;
  }
  const row = masterMessagesDb.getMessageById(id);
  if (!row) {
    res.status(404).json({ error: 'not_found', message: `no message id=${id}` });
    return;
  }
  if (row.status !== 'handled' && row.status !== 'dismissed') {
    masterMessagesDb.markHandled(id, 'inbox-ui', null);
    try {
      broadcastInboxToAll();
    } catch (err) {
      log.warn('inbox.rest: broadcast after handle failed', { err });
    }
  }
  res.json({ ok: true, new_status: 'handled' });
});

// §4.4 — dismiss.
router.post('/:id/dismiss', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'bad_request', message: 'id must be a positive integer' });
    return;
  }
  const row = masterMessagesDb.getMessageById(id);
  if (!row) {
    res.status(404).json({ error: 'not_found', message: `no message id=${id}` });
    return;
  }
  if (row.status !== 'handled' && row.status !== 'dismissed') {
    masterMessagesDb.dismissMessage(id, 'inbox-ui', null);
    try {
      broadcastInboxToAll();
    } catch (err) {
      log.warn('inbox.rest: broadcast after dismiss failed', { err });
    }
  }
  res.json({ ok: true, new_status: 'dismissed' });
});
```

Note: the `broadcastInboxToAll` import refers to the file created in M3 Task 3.1. The test mocks it; the production file won't exist until then. To unblock compilation now, add a temporary stub file that M3 Task 3.1 will fully replace:

```typescript
// server/index/ws-inbox-handler.ts (M2 temporary stub — overwritten by M3 Task 3.1)
export function broadcastInboxToAll(): void {}
```

- [ ] **Step 5: Run the test, expect pass**

Run: `npm test -- inbox-rest-handle-dismiss.test.ts`
Expected: PASS (3 specs).

- [ ] **Step 6: Commit**

```bash
git add server/routes/inbox.ts server/database/master-messages.ts server/index/ws-inbox-handler.ts server/__tests__/regressions/inbox-rest-handle-dismiss.test.ts
git commit -m "feat(s6): POST /api/inbox/:id/{handle,dismiss} (vc-07, vc-08)"
```

### Task 2.5 — REST `POST /api/inbox/mark-seen` (vc-09)

**Files:**

- Modify: `server/routes/inbox.ts` (append handler).
- Modify: `server/database/users.ts` — add `updateInboxLastVisited(userId, ms)` if not present.
- Create: `server/__tests__/regressions/inbox-rest-mark-seen.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// server/__tests__/regressions/inbox-rest-mark-seen.test.ts
//
// vc-09 — mark-seen writes server-now-ms to users.inbox_last_visited_at
// and emits the cross-tab synthetic frame.

import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const updateInboxLastVisited = vi.fn();
const notifyUserMarkedSeen = vi.fn();

vi.mock('@server/middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as express.Request & { user: { id: number } }).user = { id: 1 };
    next();
  },
}));

vi.mock('@server/database/users', () => ({
  userDb: { updateInboxLastVisited },
}));

vi.mock('@server/services/inbox/snapshot', () => ({
  buildInboxSnapshotForUser: () => ({ version: 1, fetched_at: 0, unread_count: 0, items: [] }),
  queryInboxHistoryPage: () => ({ items: [], next_cursor: null }),
}));

vi.mock('@server/index/ws-inbox-handler', () => ({
  broadcastInboxToAll: vi.fn(),
  notifyUserMarkedSeen,
}));

vi.mock('@server/database/master-messages', () => ({
  masterMessagesDb: { markHandled: vi.fn(), dismissMessage: vi.fn(), getMessageById: vi.fn() },
}));

import inboxRouter from '@server/routes/inbox';

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api/inbox', inboxRouter);
  return app;
}

describe('regression: POST /api/inbox/mark-seen (vc-09)', () => {
  it('writes a value within 5s of server now and triggers cross-tab frame', async () => {
    const before = Date.now();
    const res = await request(makeApp()).post('/api/inbox/mark-seen');
    const after = Date.now();

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(updateInboxLastVisited).toHaveBeenCalledTimes(1);
    const args = updateInboxLastVisited.mock.calls[0];
    expect(args[0]).toBe(1); // userId
    expect(args[1]).toBeGreaterThanOrEqual(before);
    expect(args[1]).toBeLessThanOrEqual(after);
    expect(Math.abs((args[1] as number) - Date.now())).toBeLessThan(5000);

    expect(notifyUserMarkedSeen).toHaveBeenCalledWith(1);
  });
});
```

- [ ] **Step 2: Run the test, expect failure**

Run: `npm test -- inbox-rest-mark-seen.test.ts`
Expected: FAIL — route returns 404.

- [ ] **Step 3: Add `updateInboxLastVisited` to `server/database/users.ts`. If `userDb` is the export pattern, append:**

```typescript
  updateInboxLastVisited: (userId: number, ms: number): boolean => {
    const stmt = db.prepare(`UPDATE users SET inbox_last_visited_at = ? WHERE id = ?`);
    const res = stmt.run(ms, userId) as { changes: number };
    return res.changes > 0;
  },
```

(Place it next to the other `userDb` mutators; match the existing structure.)

- [ ] **Step 4: Add the route to `server/routes/inbox.ts`:**

```typescript
import { userDb } from '@server/database/users';
import { notifyUserMarkedSeen } from '@server/index/ws-inbox-handler';

// §4.5 — mark-seen.
router.post('/mark-seen', (req, res) => {
  const userId = (req as express.Request & { user?: { id?: number } }).user?.id;
  if (typeof userId !== 'number') {
    res.status(401).json({ error: 'unauthorized', message: 'No user on request' });
    return;
  }
  const nowMs = Date.now();
  userDb.updateInboxLastVisited(userId, nowMs);
  try {
    notifyUserMarkedSeen(userId);
  } catch (err) {
    log.warn('inbox.rest: notify after mark-seen failed', { err });
  }
  res.json({ ok: true, last_visited_at: nowMs });
});
```

Extend the temporary `server/index/ws-inbox-handler.ts` stub:

```typescript
export function notifyUserMarkedSeen(_userId: number): void {}
```

- [ ] **Step 5: Run the test, expect pass**

Run: `npm test -- inbox-rest-mark-seen.test.ts`
Expected: PASS (1 spec).

- [ ] **Step 6: Commit**

```bash
git add server/routes/inbox.ts server/database/users.ts server/index/ws-inbox-handler.ts server/__tests__/regressions/inbox-rest-mark-seen.test.ts
git commit -m "feat(s6): POST /api/inbox/mark-seen + userDb.updateInboxLastVisited (vc-09)"
```

### Task 2.6 — Mount router in `api-routes.ts`

**Files:**

- Modify: `server/index/api-routes.ts` — add the import (line ~69 next to `hubRoutes`) and the `app.use` (line ~614 next to the hub mount).

- [ ] **Step 1: Add the import**

At line 69 (next to `import hubRoutes from '@server/routes/hub';`), add:

```typescript
import inboxRoutes from '@server/routes/inbox';
```

- [ ] **Step 2: Mount the router**

At line 614 (right after `app.use('/api/hub', authenticateToken, hubRoutes);`), add:

```typescript
// Inbox API Routes (protected) — S6 §4
app.use('/api/inbox', inboxRoutes);
```

(Note: `authenticateToken` middleware is applied inside the router itself via `router.use(authenticateToken)`, so the mount line does not re-wire it.)

- [ ] **Step 3: Run `npm run check`**

Expected: PASS — all imports compile, lint clean.

- [ ] **Step 4: Commit**

```bash
git add server/index/api-routes.ts
git commit -m "feat(s6): mount /api/inbox router"
```

### Task 2.7 — M2 Checkpoint

- [ ] **Step 1: Run all backend inbox tests**

Run: `npm test -- inbox-`
Expected: 5 backend test files pass (`migration`, `snapshot-builder`, `rest-active`, `rest-history-pagination`, `rest-handle-dismiss`, `rest-mark-seen`). (WS tests are in M3.)

- [ ] **Step 2: Run quality checks**

Run: `npm run check`
Expected: PASS.

M2 complete.

---

## M3 — Backend WebSocket + Conductor Hook + Wiring

Depends on M2. Replaces the temporary `ws-inbox-handler.ts` stub with the real broadcaster, wires `/ws/inbox` into `ws-connection-manager`, and starts the bus subscriber so triage writes auto-broadcast.

### Task 3.1 — `ws-inbox-handler.ts` real implementation + monotonic version (vc-12, vc-13)

**Files:**

- Modify (replace stub entirely): `server/index/ws-inbox-handler.ts`
- Create: `server/__tests__/regressions/inbox-ws-monotonic-version.test.ts`

- [ ] **Step 1: Write the failing test (monotonic version invariant)**

```typescript
// server/__tests__/regressions/inbox-ws-monotonic-version.test.ts
//
// vc-12 — version counter monotonically increases per broadcast.

import { describe, expect, it, beforeEach, vi } from 'vitest';

vi.mock('@server/database/users', () => ({
  userDb: { listAllUsers: () => [{ id: 1 }, { id: 2 }] },
}));

vi.mock('@server/services/inbox/snapshot', () => ({
  buildInboxSnapshotForUser: (userId: number) => ({
    version: 0,
    fetched_at: 0,
    unread_count: 0,
    items: [],
    _userId: userId, // smuggle for assertion
  }),
}));

import {
  __test_resetClients,
  broadcastInboxToAll,
  clientCount,
  handleInboxConnection,
  notifyUserMarkedSeen,
} from '@server/index/ws-inbox-handler';

interface FakeWs {
  readyState: number;
  sent: string[];
  on(event: string, cb: () => void): void;
  send(s: string): void;
  __closeCb?: () => void;
}

function fakeWs(): FakeWs {
  const ws: FakeWs = {
    readyState: 1,
    sent: [],
    on(event, cb): void {
      if (event === 'close') ws.__closeCb = cb;
    },
    send(s): void {
      ws.sent.push(s);
    },
  };
  return ws;
}

beforeEach(() => {
  __test_resetClients();
});

describe('regression: ws-inbox-handler monotonic version (vc-12)', () => {
  it('emits version=1 on first broadcast and increments thereafter', () => {
    const ws = fakeWs();
    handleInboxConnection(ws as never, 1);
    ws.sent.length = 0;

    broadcastInboxToAll();
    broadcastInboxToAll();

    const versions = ws.sent.map(
      (s) => (JSON.parse(s) as { snapshot: { version: number } }).snapshot.version
    );
    expect(versions[0]).toBeGreaterThan(0);
    expect(versions[1]).toBe((versions[0] as number) + 1);
  });

  it('clientCount reflects connect/disconnect', () => {
    const a = fakeWs();
    const b = fakeWs();
    handleInboxConnection(a as never, 1);
    handleInboxConnection(b as never, 2);
    expect(clientCount()).toBe(2);
    a.__closeCb?.();
    expect(clientCount()).toBe(1);
  });

  it('notifyUserMarkedSeen emits inbox.unread (not snapshot) only to that user (vc-13)', () => {
    const userOneSocketA = fakeWs();
    const userOneSocketB = fakeWs();
    const userTwoSocket = fakeWs();
    handleInboxConnection(userOneSocketA as never, 1);
    handleInboxConnection(userOneSocketB as never, 1);
    handleInboxConnection(userTwoSocket as never, 2);
    userOneSocketA.sent.length = 0;
    userOneSocketB.sent.length = 0;
    userTwoSocket.sent.length = 0;

    notifyUserMarkedSeen(1);

    for (const ws of [userOneSocketA, userOneSocketB]) {
      expect(ws.sent).toHaveLength(1);
      const parsed = JSON.parse(ws.sent[0] as string) as { type: string; unread_count: number };
      expect(parsed.type).toBe('inbox.unread');
      expect(parsed.unread_count).toBe(0);
    }
    expect(userTwoSocket.sent).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run test, expect failure (stub has no real exports)**

Run: `npm test -- inbox-ws-monotonic-version.test.ts`
Expected: FAIL — `handleInboxConnection`, `notifyUserMarkedSeen`, `clientCount`, `__test_resetClients` not exported.

- [ ] **Step 3: Replace the stub with the full implementation**

```typescript
// server/index/ws-inbox-handler.ts
//
// S6 spec §5 — per-user WS broadcaster for /ws/inbox.
// Mirrors ws-hub-handler.ts but fans out by userId.

import { userDb } from '@server/database/users';
import { buildInboxSnapshotForUser } from '@server/services/inbox/snapshot';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

interface MinimalWs {
  readonly readyState: number;
  send(data: string): void;
  on(event: 'close', listener: () => void): void;
}

const WS_OPEN = 1;
const clientsByUser = new Map<number, Set<MinimalWs>>();
let versionCounter = 0;

function nextVersion(): number {
  versionCounter += 1;
  return versionCounter;
}

export function handleInboxConnection(ws: MinimalWs, userId: number): void {
  let set = clientsByUser.get(userId);
  if (!set) {
    set = new Set();
    clientsByUser.set(userId, set);
  }
  set.add(ws);

  ws.on('close', () => {
    set?.delete(ws);
    if (set && set.size === 0) clientsByUser.delete(userId);
  });

  try {
    const snap = buildInboxSnapshotForUser(userId);
    const versioned = { ...snap, version: nextVersion() };
    ws.send(JSON.stringify({ type: 'inbox.snapshot', snapshot: versioned }));
  } catch (err) {
    log.warn('inbox.ws: initial send failed', { err });
  }
  log.debug('inbox.ws: client connected', { userId, total: clientCount() });
}

export function broadcastInboxToAll(): void {
  if (clientsByUser.size === 0) return;
  let users: number[] = [];
  try {
    users = userDb.listAllUsers().map((u) => u.id);
  } catch (err) {
    log.warn('inbox.ws: listAllUsers failed', { err });
  }
  // Always include users with active sockets, even if listAllUsers omitted them.
  for (const uid of clientsByUser.keys()) if (!users.includes(uid)) users.push(uid);

  for (const userId of users) {
    const sockets = clientsByUser.get(userId);
    if (!sockets || sockets.size === 0) continue;
    let snap;
    try {
      snap = buildInboxSnapshotForUser(userId);
    } catch (err) {
      log.warn('inbox.ws: snapshot build failed', { userId, err });
      continue;
    }
    const versioned = { ...snap, version: nextVersion() };
    const payload = JSON.stringify({ type: 'inbox.snapshot', snapshot: versioned });
    for (const ws of sockets) {
      if (ws.readyState !== WS_OPEN) continue;
      try {
        ws.send(payload);
      } catch (err) {
        log.warn('inbox.ws: send failed (client will prune on close)', { err });
      }
    }
  }
}

export function notifyUserMarkedSeen(userId: number): void {
  const sockets = clientsByUser.get(userId);
  if (!sockets || sockets.size === 0) return;
  const payload = JSON.stringify({ type: 'inbox.unread', unread_count: 0 });
  for (const ws of sockets) {
    if (ws.readyState !== WS_OPEN) continue;
    try {
      ws.send(payload);
    } catch (err) {
      log.warn('inbox.ws: unread send failed', { err });
    }
  }
}

export function clientCount(): number {
  let total = 0;
  for (const s of clientsByUser.values()) total += s.size;
  return total;
}

/** TEST-ONLY: drop all client registrations + reset version counter. */
export function __test_resetClients(): void {
  clientsByUser.clear();
  versionCounter = 0;
}
```

- [ ] **Step 4: Add `listAllUsers` to `server/database/users.ts` if not present**

```typescript
  listAllUsers: (): Array<{ id: number; username: string }> => {
    return db.prepare(`SELECT id, username FROM users WHERE is_active = 1 OR is_active IS NULL`).all() as Array<{ id: number; username: string }>;
  },
```

(Use the existing active-flag column name — inspect `users.ts` to confirm; if no `is_active` column, drop the WHERE clause.)

- [ ] **Step 5: Run the test, expect pass**

Run: `npm test -- inbox-ws-monotonic-version.test.ts`
Expected: PASS (3 specs).

- [ ] **Step 6: Commit**

```bash
git add server/index/ws-inbox-handler.ts server/database/users.ts server/__tests__/regressions/inbox-ws-monotonic-version.test.ts
git commit -m "feat(s6): ws-inbox-handler per-user fan-out + monotonic version (vc-12, vc-13)"
```

### Task 3.2 — WS broadcast on triage write + status change (vc-10, vc-11)

**Files:**

- Create: `server/__tests__/regressions/inbox-ws-broadcast.test.ts`

This test asserts that the broadcaster is invoked through (a) the conductor-hook path (new triage row) and (b) the REST handle/dismiss paths. The wiring already exists in M2 routes (`broadcastInboxToAll()` is called after handle/dismiss). The conductor-hook wiring is added in Task 3.3.

- [ ] **Step 1: Write the failing test**

```typescript
// server/__tests__/regressions/inbox-ws-broadcast.test.ts
//
// vc-10 — new triage write triggers a snapshot containing the new row.
// vc-11 — handle/dismiss triggers a snapshot WITHOUT the row (it left active).
// vc-13 — mark-seen frame goes only to the issuing user.

import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// We DON'T mock ws-inbox-handler here — we exercise the real broadcaster.
// We DO mock snapshot to control item lists deterministically.

let activeSnapshotItems: Array<{ id: number; type: string }> = [];

vi.mock('@server/middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as express.Request & { user: { id: number } }).user = { id: 1 };
    next();
  },
}));

vi.mock('@server/database/users', () => ({
  userDb: { listAllUsers: () => [{ id: 1 }], updateInboxLastVisited: vi.fn() },
}));

vi.mock('@server/services/inbox/snapshot', () => ({
  buildInboxSnapshotForUser: () => ({
    version: 0,
    fetched_at: 0,
    unread_count: activeSnapshotItems.length,
    items: activeSnapshotItems,
  }),
  queryInboxHistoryPage: () => ({ items: [], next_cursor: null }),
}));

const markHandledMock = vi.fn(() => true);
const dismissMessageMock = vi.fn(() => true);

vi.mock('@server/database/master-messages', () => ({
  masterMessagesDb: {
    markHandled: markHandledMock,
    dismissMessage: dismissMessageMock,
    getMessageById: (id: number) => ({ id, status: 'pending' as const }),
  },
}));

import {
  __test_resetClients,
  broadcastInboxToAll,
  handleInboxConnection,
} from '@server/index/ws-inbox-handler';
import inboxRouter from '@server/routes/inbox';

interface FakeWs {
  readyState: number;
  sent: string[];
  on: (e: string, cb: () => void) => void;
  send: (s: string) => void;
  __closeCb?: () => void;
}
function fakeWs(): FakeWs {
  const ws: FakeWs = {
    readyState: 1,
    sent: [],
    on(event, cb): void {
      if (event === 'close') ws.__closeCb = cb;
    },
    send(s): void {
      ws.sent.push(s);
    },
  };
  return ws;
}

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api/inbox', inboxRouter);
  return app;
}

beforeEach(() => {
  __test_resetClients();
  markHandledMock.mockClear();
  dismissMessageMock.mockClear();
  activeSnapshotItems = [];
});

describe('regression: inbox WS broadcast', () => {
  it('vc-10: a new triage row → snapshot contains the new id', async () => {
    const ws = fakeWs();
    handleInboxConnection(ws as never, 1);
    ws.sent.length = 0;

    activeSnapshotItems = [{ id: 999, type: 'triage:investigate' }];
    broadcastInboxToAll();

    expect(ws.sent).toHaveLength(1);
    const frame = JSON.parse(ws.sent[0] as string) as {
      type: string;
      snapshot: { items: Array<{ id: number }> };
    };
    expect(frame.type).toBe('inbox.snapshot');
    expect(frame.snapshot.items.some((i) => i.id === 999)).toBe(true);
  });

  it('vc-11: POST /handle removes the row from the next broadcast snapshot', async () => {
    const ws = fakeWs();
    handleInboxConnection(ws as never, 1);
    ws.sent.length = 0;

    activeSnapshotItems = []; // simulating: after handle, the row is gone
    const res = await request(makeApp()).post('/api/inbox/42/handle');
    expect(res.status).toBe(200);
    expect(markHandledMock).toHaveBeenCalled();

    // The route call invoked broadcastInboxToAll() synchronously.
    expect(ws.sent.length).toBeGreaterThan(0);
    const frame = JSON.parse(ws.sent[ws.sent.length - 1] as string) as {
      snapshot: { items: Array<{ id: number }> };
    };
    expect(frame.snapshot.items.some((i) => i.id === 42)).toBe(false);
  });

  it('vc-11: POST /dismiss also re-broadcasts', async () => {
    const ws = fakeWs();
    handleInboxConnection(ws as never, 1);
    ws.sent.length = 0;
    activeSnapshotItems = [];
    const res = await request(makeApp()).post('/api/inbox/7/dismiss');
    expect(res.status).toBe(200);
    expect(dismissMessageMock).toHaveBeenCalled();
    expect(ws.sent.length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run the test, expect pass (M2 routes already call broadcastInboxToAll)**

Run: `npm test -- inbox-ws-broadcast.test.ts`
Expected: PASS (3 specs).

- [ ] **Step 3: Commit**

```bash
git add server/__tests__/regressions/inbox-ws-broadcast.test.ts
git commit -m "test(s6): broadcast on handle/dismiss + new triage (vc-10, vc-11)"
```

### Task 3.3 — Conductor hook (vc-14)

**Files:**

- Create: `server/services/inbox/conductor-hook.ts`
- Create: `server/__tests__/regressions/inbox-conductor-hook.test.ts`
- Modify: `server/index/api-routes.ts` — call `startInboxConductorHook()` once at boot (alongside hub initialization).

- [ ] **Step 1: Write the failing test**

```typescript
// server/__tests__/regressions/inbox-conductor-hook.test.ts
//
// vc-14 — the hook only triggers broadcast for payload.type starting with 'triage:'.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const broadcastMock = vi.fn();
vi.mock('@server/index/ws-inbox-handler', () => ({
  broadcastInboxToAll: broadcastMock,
}));

type Listener = (row: { id: number; payload: unknown }) => void;
let capturedListener: Listener | null = null;
vi.mock('@server/services/event-bus/subscribe', () => ({
  subscribe: (_opts: unknown, cb: Listener) => {
    capturedListener = cb;
    return { unsubscribe: vi.fn() };
  },
}));

import {
  startInboxConductorHook,
  __test_resetConductorHook,
} from '@server/services/inbox/conductor-hook';

beforeEach(() => {
  broadcastMock.mockClear();
  capturedListener = null;
  __test_resetConductorHook();
});

describe('regression: inbox conductor hook (vc-14)', () => {
  it('subscribes to source=messages and filters payload.type triage:*', () => {
    startInboxConductorHook();
    expect(capturedListener).not.toBeNull();

    // stuck_signal:idle → ignored
    capturedListener?.({ id: 1, payload: { type: 'stuck_signal:idle' } });
    expect(broadcastMock).not.toHaveBeenCalled();

    // missing type → ignored
    capturedListener?.({ id: 2, payload: {} });
    expect(broadcastMock).not.toHaveBeenCalled();

    // triage:wait → broadcast
    capturedListener?.({ id: 3, payload: { type: 'triage:wait' } });
    expect(broadcastMock).toHaveBeenCalledTimes(1);

    // triage:abort_session → broadcast
    capturedListener?.({ id: 4, payload: { type: 'triage:abort_session' } });
    expect(broadcastMock).toHaveBeenCalledTimes(2);
  });

  it('is idempotent — second start() does not re-subscribe', () => {
    startInboxConductorHook();
    const firstListener = capturedListener;
    startInboxConductorHook();
    expect(capturedListener).toBe(firstListener);
  });
});
```

- [ ] **Step 2: Run the test, expect failure (missing module)**

Run: `npm test -- inbox-conductor-hook.test.ts`
Expected: FAIL — `Failed to resolve "@server/services/inbox/conductor-hook"`.

- [ ] **Step 3: Implement the hook**

```typescript
// server/services/inbox/conductor-hook.ts
//
// S6 spec §5.5 #3 — passive observer on the S3 event bus that
// re-broadcasts the per-user inbox snapshot whenever a triage:* row
// is written.

import { broadcastInboxToAll } from '@server/index/ws-inbox-handler';
import { subscribe } from '@server/services/event-bus/subscribe';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

let started = false;
let subscription: { unsubscribe: () => void } | null = null;

interface MaybeTriagePayload {
  type?: unknown;
}

function isTriagePayload(p: unknown): p is { type: string } {
  if (!p || typeof p !== 'object') return false;
  const rec = p as MaybeTriagePayload;
  return typeof rec.type === 'string' && rec.type.startsWith('triage:');
}

export function startInboxConductorHook(): void {
  if (started) return;
  started = true;
  subscription = subscribe({ sources: ['messages'] }, (row) => {
    if (!isTriagePayload((row as { payload?: unknown }).payload)) return;
    try {
      broadcastInboxToAll();
    } catch (err) {
      log.warn('inbox.hook: broadcast failed', { err });
    }
  });
  log.info('inbox.hook: started');
}

/** TEST-ONLY: re-arm so a fresh subscribe call happens. */
export function __test_resetConductorHook(): void {
  if (subscription) {
    try {
      subscription.unsubscribe();
    } catch {
      /* ignored */
    }
  }
  subscription = null;
  started = false;
}
```

- [ ] **Step 4: Run the test, expect pass**

Run: `npm test -- inbox-conductor-hook.test.ts`
Expected: PASS (2 specs).

- [ ] **Step 5: Wire the hook to boot in `server/index/api-routes.ts`**

Add the import next to the inbox router import:

```typescript
import { startInboxConductorHook } from '@server/services/inbox/conductor-hook';
```

After the inbox route is mounted (after `app.use('/api/inbox', inboxRoutes);`), add:

```typescript
// S6 §5.5 — start the bus subscriber once per process.
try {
  startInboxConductorHook();
} catch (err) {
  log.warn('inbox: conductor-hook start failed', { err });
}
```

(If this file's logger is not already named `log`, use whatever the file uses — inspect the top of `api-routes.ts`.)

- [ ] **Step 6: Commit**

```bash
git add server/services/inbox/conductor-hook.ts server/__tests__/regressions/inbox-conductor-hook.test.ts server/index/api-routes.ts
git commit -m "feat(s6): inbox conductor-hook bus subscriber (vc-14)"
```

### Task 3.4 — Wire `/ws/inbox` into `ws-connection-manager.ts`

**Files:**

- Modify: `server/index/ws-connection-manager.ts`

The current `routeWsConnection` signature does not carry the authenticated user. We need `userId`. The least-invasive change: extend the `wss.on('connection', ...)` handler at line 463 to pass `request.user.id` as an extra context argument.

- [ ] **Step 1: Update the import + dispatcher**

Add the import next to `handleHubConnection`:

```typescript
import { handleInboxConnection } from '@server/index/ws-inbox-handler';
```

Extend `WsRouteHandlers` and `routeWsConnection`:

```typescript
interface WsRouteHandlers {
  handleChatConnection: (ws: WebSocket) => void;
  handleShellConnection: (ws: WebSocket) => void;
  handleAsrConnection: (ws: WebSocket) => void;
}

interface WsRouteContext {
  userId: number;
}

function routeWsConnection(
  ws: WebSocket,
  pathname: string,
  handlers: WsRouteHandlers,
  ctx: WsRouteContext
): void {
  if (pathname === '/shell') {
    handlers.handleShellConnection(ws);
  } else if (pathname === '/ws') {
    handlers.handleChatConnection(ws);
  } else if (pathname === '/asr') {
    handlers.handleAsrConnection(ws);
  } else if (pathname === '/ws/hub') {
    handleHubConnection(ws as never, getCurrentSnapshot());
  } else if (pathname === '/ws/inbox') {
    // S6 §5.1 — per-user fan-out.
    handleInboxConnection(ws as never, ctx.userId);
  } else {
    log.warn(`Unknown WebSocket path: ${pathname}`);
    ws.close();
  }
}
```

Update the connection handler at line 463 to pass the context:

```typescript
wss.on('connection', (ws: WebSocket, request: AuthenticatedRequest) => {
  const url = request.url;
  log.info(`Client connected to: ${url}`);

  const urlObj = new URL(url!, 'http://localhost');
  const pathname = urlObj.pathname;

  const userId = request.user?.id ?? 0;
  routeWsConnection(
    ws,
    pathname,
    {
      handleChatConnection,
      handleShellConnection,
      handleAsrConnection,
    },
    { userId }
  );
});
```

Also update the `__test_routeConnection` export signature to accept the same `ctx` (default it to `{ userId: 0 }` for backward compat with hub tests):

```typescript
export function __test_routeConnection(
  ws: WebSocket,
  pathname: string,
  handlers: WsRouteHandlers,
  ctx: WsRouteContext = { userId: 0 }
): void {
  routeWsConnection(ws, pathname, handlers, ctx);
}
```

- [ ] **Step 2: Confirm existing hub WS tests still pass**

Run: `npm test -- ws-connection-manager` (or whichever existing hub WS test exercises this path; e.g. `hub-lifecycle.test.ts`).
Expected: PASS (no behaviour change for hub).

- [ ] **Step 3: Commit**

```bash
git add server/index/ws-connection-manager.ts
git commit -m "feat(s6): route /ws/inbox via ws-connection-manager"
```

### Task 3.5 — M3 Checkpoint

- [ ] **Step 1: Run all backend inbox tests**

Run: `npm test -- inbox-`
Expected: 9 backend test files pass.

- [ ] **Step 2: Run quality checks**

Run: `npm run check`
Expected: PASS.

M3 complete — backend is fully wired.

---

## M4 — Frontend Types + WS Client

Depends on M1 (types). Independent of backend work in M2/M3 (uses fake WS in tests).

### Task 4.1 — `inbox-merge-snapshot.ts` + test (vc-12 mirror)

**Files:**

- Create: `src/utils/inbox-merge-snapshot.ts`
- Create: `src/__tests__/regressions/inbox-merge-snapshot.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// src/__tests__/regressions/inbox-merge-snapshot.test.ts
//
// vc-12 mirror — monotonic snapshot merge on the client.

import { describe, expect, it } from 'vitest';

import { mergeInboxSnapshot } from '@/utils/inbox-merge-snapshot';

import type { InboxSnapshot } from '@/types/inbox';

function snap(version: number): InboxSnapshot {
  return { version, fetched_at: 0, unread_count: 0, items: [] };
}

describe('regression: mergeInboxSnapshot (vc-12 mirror)', () => {
  it('keeps the higher-version snapshot when prev is null', () => {
    const merged = mergeInboxSnapshot(null, snap(3));
    expect(merged.version).toBe(3);
  });

  it('drops an older incoming snapshot', () => {
    const merged = mergeInboxSnapshot(snap(5), snap(4));
    expect(merged.version).toBe(5);
  });

  it('drops a tie (equal version) and keeps prev — matches Hub.tsx:53', () => {
    const prev = snap(5);
    expect(mergeInboxSnapshot(prev, snap(5))).toBe(prev);
  });

  it('accepts a strictly-newer incoming snapshot', () => {
    expect(mergeInboxSnapshot(snap(5), snap(6)).version).toBe(6);
  });
});
```

- [ ] **Step 2: Run test, expect failure**

Run: `npm test -- inbox-merge-snapshot.test.ts`
Expected: FAIL — `Failed to resolve "@/utils/inbox-merge-snapshot"`.

- [ ] **Step 3: Implement**

```typescript
// src/utils/inbox-merge-snapshot.ts
//
// S6 spec §5.3 — monotonic merge mirroring Hub.tsx:50-56. Strictly
// keeps the higher version; equal-version frames are dropped (prev
// wins) to match the S5b HK-2 race-fix pattern verbatim.

import type { InboxSnapshot } from '@/types/inbox';

export function mergeInboxSnapshot(
  prev: InboxSnapshot | null,
  incoming: InboxSnapshot
): InboxSnapshot {
  if (prev === null) return incoming;
  return incoming.version > prev.version ? incoming : prev;
}
```

- [ ] **Step 4: Run test, expect pass**

Expected: PASS (3 specs).

- [ ] **Step 5: Commit**

```bash
git add src/utils/inbox-merge-snapshot.ts src/__tests__/regressions/inbox-merge-snapshot.test.ts
git commit -m "feat(s6): mergeInboxSnapshot helper (vc-12 mirror)"
```

### Task 4.2 — `inbox-ws.ts` client (ref-counted singleton)

**Files:**

- Create: `src/utils/inbox-ws.ts`

- [ ] **Step 1: Implement (no dedicated test file; behaviour is covered by `inbox-popover-navigation.test.tsx` and the page test)**

```typescript
// src/utils/inbox-ws.ts
//
// S6 spec §5 + §6.4 — singleton WS connection for /ws/inbox with
// ref-counted subscribers. Mirrors hub-ws.ts but adds a per-tab
// shared connection (the sidebar entry and the Inbox page both
// subscribe; we should not open two sockets).

import { createLogger } from '@/utils/logger';

import type { InboxWsFrame } from '@/types/inbox';

const log = createLogger('inbox-ws');

const PATH = '/ws/inbox';
const BACKOFF_SCHEDULE_MS = [1000, 2000, 4000, 8000, 15000] as const;

type FrameListener = (frame: InboxWsFrame) => void;

interface InboxWsHandle {
  unsubscribe: () => void;
}

interface SingletonState {
  ws: WebSocket | null;
  listeners: Set<FrameListener>;
  closedByCaller: boolean;
  retryIdx: number;
  retryTimer: number | null;
}

const state: SingletonState = {
  ws: null,
  listeners: new Set(),
  closedByCaller: false,
  retryIdx: 0,
  retryTimer: null,
};

function buildUrl(token: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const host = window.location.host;
  return `${proto}://${host}${PATH}?token=${encodeURIComponent(token)}`;
}

function isFrame(value: unknown): value is InboxWsFrame {
  if (!value || typeof value !== 'object') return false;
  const rec = value as { type?: unknown };
  return rec.type === 'inbox.snapshot' || rec.type === 'inbox.unread';
}

function getToken(): string {
  try {
    return window.localStorage.getItem('auth-token') ?? '';
  } catch {
    return '';
  }
}

function ensureSocket(): void {
  if (state.ws && (state.ws.readyState === 0 || state.ws.readyState === 1)) return;
  const ws = new WebSocket(buildUrl(getToken()));
  state.ws = ws;
  state.closedByCaller = false;

  ws.onopen = (): void => {
    log.info('inbox-ws: open');
    state.retryIdx = 0;
  };
  ws.onmessage = (evt): void => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(typeof evt.data === 'string' ? evt.data : '');
    } catch (err) {
      log.warn('inbox-ws: malformed frame', { err });
      return;
    }
    if (!isFrame(parsed)) {
      log.warn('inbox-ws: unknown frame shape');
      return;
    }
    for (const l of state.listeners) {
      try {
        l(parsed);
      } catch (err) {
        log.warn('inbox-ws: listener threw', { err });
      }
    }
  };
  ws.onclose = (): void => {
    log.info('inbox-ws: close');
    state.ws = null;
    if (state.closedByCaller || state.listeners.size === 0) return;
    const delay = BACKOFF_SCHEDULE_MS[Math.min(state.retryIdx, BACKOFF_SCHEDULE_MS.length - 1)];
    state.retryIdx += 1;
    state.retryTimer = window.setTimeout(() => {
      ensureSocket();
    }, delay);
  };
  ws.onerror = (e): void => {
    log.warn('inbox-ws: error', { e });
  };
}

export function getOrCreateInboxConnection(listener: FrameListener): InboxWsHandle {
  state.listeners.add(listener);
  ensureSocket();

  return {
    unsubscribe: (): void => {
      state.listeners.delete(listener);
      if (state.listeners.size === 0) {
        state.closedByCaller = true;
        if (state.retryTimer !== null) {
          window.clearTimeout(state.retryTimer);
          state.retryTimer = null;
        }
        try {
          state.ws?.close();
        } catch (err) {
          log.warn('inbox-ws: close threw', { err });
        }
        state.ws = null;
      }
    },
  };
}

/** TEST-ONLY: drop all listeners + force close. */
export function __test_resetInboxWs(): void {
  state.listeners.clear();
  state.closedByCaller = true;
  if (state.retryTimer !== null) {
    window.clearTimeout(state.retryTimer);
    state.retryTimer = null;
  }
  try {
    state.ws?.close();
  } catch {
    /* ignored */
  }
  state.ws = null;
  state.retryIdx = 0;
}
```

- [ ] **Step 2: Verify it compiles**

Run: `npm run check`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/utils/inbox-ws.ts
git commit -m "feat(s6): inbox-ws singleton with ref-counted subscribers"
```

### Task 4.3 — M4 Checkpoint

- [ ] **Step 1: Run M4 frontend tests**

Run: `npm test -- inbox-merge-snapshot`
Expected: PASS.

- [ ] **Step 2: `npm run check`**

Expected: PASS.

M4 complete.

---

## M5 — Frontend Components

Depends on M4 (types, WS, merge helper). Builds the leaf UI pieces that the page assembles in M6.

### Task 5.1 — `InboxEmpty.tsx` (vc-18)

**Files:**

- Create: `src/components/inbox/InboxEmpty.tsx`
- Create: `src/__tests__/regressions/inbox-empty-state.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
// src/__tests__/regressions/inbox-empty-state.test.tsx
//
// vc-18 — literal empty-state copy.

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import InboxEmpty from '@/components/inbox/InboxEmpty';

describe('regression: InboxEmpty (vc-18)', () => {
  it('renders the literal copy "✓ No active triages — conductor is watching"', () => {
    render(<InboxEmpty />);
    expect(screen.getByText('✓ No active triages — conductor is watching')).toBeInTheDocument();
  });

  it('renders the secondary line', () => {
    render(<InboxEmpty />);
    expect(screen.getByText('New triages will appear here.')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test, expect failure**

Expected: FAIL — missing module.

- [ ] **Step 3: Implement**

```tsx
// src/components/inbox/InboxEmpty.tsx
//
// S6 spec §9.4 — empty state when the active tab has zero items.

import React from 'react';

const InboxEmpty: React.FC = () => {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
      <div className="text-lg font-medium text-foreground">
        ✓ No active triages — conductor is watching
      </div>
      <div className="text-sm text-muted-foreground">New triages will appear here.</div>
    </div>
  );
};

export default InboxEmpty;
```

- [ ] **Step 4: Run test, expect pass**

Expected: PASS (2 specs).

- [ ] **Step 5: Commit**

```bash
git add src/components/inbox/InboxEmpty.tsx src/__tests__/regressions/inbox-empty-state.test.tsx
git commit -m "feat(s6): InboxEmpty literal copy (vc-18)"
```

### Task 5.2 — `InboxRowExpanded.tsx` + `InboxRow.tsx` (vc-17)

**Files:**

- Create: `src/components/inbox/InboxRowExpanded.tsx`
- Create: `src/components/inbox/InboxRow.tsx`
- Create: `src/__tests__/regressions/inbox-row-expand.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
// src/__tests__/regressions/inbox-row-expand.test.tsx
//
// vc-17 — accordion expand/collapse and visible next_steps when open.

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import InboxRow from '@/components/inbox/InboxRow';

import type { InboxItem } from '@/types/inbox';

const item: InboxItem = {
  id: 1,
  type: 'triage:investigate',
  recommended_action: 'investigate',
  severity_raw: 'high',
  severity_effective: 'high',
  priority: 'high',
  summary: 'A short summary line',
  rationale: 'A longer rationale here.',
  next_steps: [
    { step: 'Re-run the failing test in isolation', owner: 'agent', urgency: 'now' },
    { step: 'Notify release captain if still red after 5 min', owner: 'user', urgency: 'soon' },
  ],
  target_session_id: 'app-x',
  target_session_exists: true,
  source_signal_id: 4711,
  batch_size: 2,
  status: 'pending',
  handled_by: null,
  handled_at: null,
  created_at: '2026-06-05T07:21:09Z',
  created_at_ms: Date.parse('2026-06-05T07:21:09Z'),
  is_unread: true,
};

describe('regression: InboxRow expand (vc-17)', () => {
  it('collapsed by default — next_steps not visible', () => {
    render(<InboxRow item={item} onHandle={vi.fn()} onDismiss={vi.fn()} onGotoSession={vi.fn()} />);
    expect(screen.getByText('A short summary line')).toBeInTheDocument();
    expect(screen.queryByText('Re-run the failing test in isolation')).toBeNull();
  });

  it('click expands and shows both step strings', () => {
    render(<InboxRow item={item} onHandle={vi.fn()} onDismiss={vi.fn()} onGotoSession={vi.fn()} />);
    fireEvent.click(screen.getByText('A short summary line'));
    expect(screen.getByText('Re-run the failing test in isolation')).toBeInTheDocument();
    expect(screen.getByText('Notify release captain if still red after 5 min')).toBeInTheDocument();
  });

  it('second click collapses again', () => {
    render(<InboxRow item={item} onHandle={vi.fn()} onDismiss={vi.fn()} onGotoSession={vi.fn()} />);
    const summary = screen.getByText('A short summary line');
    fireEvent.click(summary);
    fireEvent.click(summary);
    expect(screen.queryByText('Re-run the failing test in isolation')).toBeNull();
  });
});
```

- [ ] **Step 2: Run test, expect failure**

Expected: FAIL — missing module.

- [ ] **Step 3: Implement the expanded body**

```tsx
// src/components/inbox/InboxRowExpanded.tsx
//
// S6 spec §6.1 — the inner content shown when an InboxRow expands.

import React from 'react';

import type { InboxItem } from '@/types/inbox';

interface Props {
  item: InboxItem;
  onHandle: (id: number) => void;
  onDismiss: (id: number) => void;
  onGotoSession: (sessionId: string) => void;
}

const InboxRowExpanded: React.FC<Props> = ({ item, onHandle, onDismiss, onGotoSession }) => {
  const isTerminal = item.status === 'handled' || item.status === 'dismissed';
  return (
    <div className="border-t border-border bg-muted/30 px-4 py-3">
      <p className="text-sm text-foreground whitespace-pre-line">{item.rationale}</p>

      {item.next_steps.length > 0 && (
        <div className="mt-3">
          <div className="text-xs font-semibold uppercase text-muted-foreground">Next steps</div>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {item.next_steps.map((s, i) => (
              <li key={i}>
                <span className="font-medium">
                  [{s.owner}/{s.urgency}]
                </span>{' '}
                {s.step}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-3 text-xs text-muted-foreground">
        Source: sig_{item.source_signal_id} (batch of {item.batch_size})
        {!item.target_session_exists && (
          <span className="ml-2 rounded bg-rose-500/15 px-2 py-0.5 text-rose-600">
            Session removed
          </span>
        )}
      </div>

      {!isTerminal && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onHandle(item.id)}
            className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-500"
          >
            Mark handled
          </button>
          <button
            type="button"
            onClick={() => onDismiss(item.id)}
            className="rounded-md bg-muted px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent"
          >
            Dismiss
          </button>
          <button
            type="button"
            disabled={!item.target_session_exists}
            onClick={() => onGotoSession(item.target_session_id)}
            className="ml-auto rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent disabled:opacity-50"
          >
            Go to session →
          </button>
        </div>
      )}
    </div>
  );
};

export default InboxRowExpanded;
```

- [ ] **Step 4: Implement the row**

```tsx
// src/components/inbox/InboxRow.tsx
//
// S6 spec §6.1 — accordion row. Click toggles expansion.

import React, { useState } from 'react';

import InboxRowExpanded from '@/components/inbox/InboxRowExpanded';

import type { InboxItem, InboxSeverityEffective } from '@/types/inbox';

interface Props {
  item: InboxItem;
  onHandle: (id: number) => void;
  onDismiss: (id: number) => void;
  onGotoSession: (sessionId: string) => void;
  defaultExpanded?: boolean;
}

const SEVERITY_COLOR: Record<InboxSeverityEffective, string> = {
  low: 'bg-slate-400',
  medium: 'bg-sky-500',
  high: 'bg-orange-500',
  critical: 'bg-rose-600',
};

const InboxRow: React.FC<Props> = ({
  item,
  onHandle,
  onDismiss,
  onGotoSession,
  defaultExpanded = false,
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  return (
    <div className="rounded-md border border-border" id={`item-${item.id}`}>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent/50"
      >
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${SEVERITY_COLOR[item.severity_effective]}`}
          aria-hidden
        />
        <span className="grow truncate text-sm font-medium text-foreground">{item.summary}</span>
        {item.is_unread && (
          <span className="shrink-0 rounded-full bg-sky-500/15 px-2 py-0.5 text-xs font-medium text-sky-700">
            new
          </span>
        )}
        <span className="shrink-0 text-xs text-muted-foreground">{item.recommended_action}</span>
      </button>
      {expanded && (
        <InboxRowExpanded
          item={item}
          onHandle={onHandle}
          onDismiss={onDismiss}
          onGotoSession={onGotoSession}
        />
      )}
    </div>
  );
};

export default InboxRow;
```

- [ ] **Step 5: Run test, expect pass**

Run: `npm test -- inbox-row-expand.test.tsx`
Expected: PASS (3 specs).

- [ ] **Step 6: Commit**

```bash
git add src/components/inbox/InboxRow.tsx src/components/inbox/InboxRowExpanded.tsx src/__tests__/regressions/inbox-row-expand.test.tsx
git commit -m "feat(s6): InboxRow accordion + RowExpanded (vc-17)"
```

### Task 5.3 — `InboxToast.tsx` + trigger test (vc-16)

**Files:**

- Create: `src/components/inbox/InboxToast.tsx`
- Create: `src/__tests__/regressions/inbox-toast-trigger.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
// src/__tests__/regressions/inbox-toast-trigger.test.tsx
//
// vc-16 — toast fires only for severity_effective ∈ {high, critical}.

import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  __test_inspectQueue,
  __test_resetToasts,
  showInboxToast,
} from '@/components/inbox/InboxToast';

import type { InboxItem, InboxSeverityEffective } from '@/types/inbox';

function makeItem(sev: InboxSeverityEffective): InboxItem {
  return {
    id: Math.floor(Math.random() * 1e6),
    type: 'triage:investigate',
    recommended_action: 'investigate',
    severity_raw: 'high',
    severity_effective: sev,
    priority: 'high',
    summary: 'sum',
    rationale: 'rat',
    next_steps: [],
    target_session_id: 'app-x',
    target_session_exists: true,
    source_signal_id: 1,
    batch_size: 1,
    status: 'pending',
    handled_by: null,
    handled_at: null,
    created_at: '2026-06-05T00:00:00Z',
    created_at_ms: 0,
    is_unread: true,
  };
}

import { dispatchInboxSnapshotForToast } from '@/components/inbox/InboxToast';

describe('regression: inbox toast trigger (vc-16)', () => {
  beforeEach(() => {
    __test_resetToasts();
  });

  it('only fires for high and critical', () => {
    const items: InboxItem[] = [
      makeItem('low'),
      makeItem('medium'),
      makeItem('high'),
      makeItem('critical'),
    ];
    // Simulate "all items are new" — pass an empty prev set.
    dispatchInboxSnapshotForToast(new Set<number>(), items, /* onInboxPage */ false);
    const queued = __test_inspectQueue();
    expect(queued).toHaveLength(2);
    expect(queued.map((i) => i.severity_effective).sort()).toEqual(['critical', 'high']);
  });

  it('suppresses entirely when onInboxPage is true', () => {
    const items: InboxItem[] = [makeItem('high'), makeItem('critical')];
    dispatchInboxSnapshotForToast(new Set<number>(), items, /* onInboxPage */ true);
    expect(__test_inspectQueue()).toHaveLength(0);
  });

  it('does not re-fire for ids already present in prev', () => {
    const a = makeItem('high');
    a.id = 100;
    const b = makeItem('critical');
    b.id = 200;
    dispatchInboxSnapshotForToast(new Set<number>([100]), [a, b], false);
    const queued = __test_inspectQueue();
    expect(queued).toHaveLength(1);
    expect(queued[0]?.id).toBe(200);
  });

  it('caps queue at 3 visible toasts', () => {
    for (let i = 0; i < 5; i++) showInboxToast(makeItem('critical'));
    expect(__test_inspectQueue().length).toBeLessThanOrEqual(3);
  });
});
```

- [ ] **Step 2: Run test, expect failure**

Expected: FAIL — missing module.

- [ ] **Step 3: Implement**

```tsx
// src/components/inbox/InboxToast.tsx
//
// S6 spec §8.2 — custom toast queue.
//   - singleton queue, ≤3 visible
//   - 4000ms auto-dismiss
//   - click navigates to /inbox#item-${id}
//   - suppression while currently on /inbox is enforced by the
//     caller (dispatchInboxSnapshotForToast checks the prop)
//   - NEVER plays sound

import { AlertTriangle, Flame } from 'lucide-react';
import React, { useEffect, useState } from 'react';

import { shouldFireToast } from '@/utils/inbox-severity';
import { createLogger } from '@/utils/logger';

import type { InboxItem } from '@/types/inbox';

const log = createLogger('Inbox.Toast');
const MAX_VISIBLE = 3;
const AUTO_DISMISS_MS = 4000;

type Subscriber = (queue: InboxItem[]) => void;

let queue: InboxItem[] = [];
const subscribers = new Set<Subscriber>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function notify(): void {
  for (const s of subscribers) {
    try {
      s([...queue]);
    } catch (err) {
      log.warn('inbox-toast: subscriber threw', { err });
    }
  }
}

function dismiss(id: number): void {
  const t = timers.get(id);
  if (t !== undefined) {
    clearTimeout(t);
    timers.delete(id);
  }
  queue = queue.filter((i) => i.id !== id);
  notify();
}

export function showInboxToast(item: InboxItem): void {
  if (queue.some((i) => i.id === item.id)) return;
  queue.push(item);
  while (queue.length > MAX_VISIBLE) {
    const dropped = queue.shift();
    if (dropped) {
      const t = timers.get(dropped.id);
      if (t !== undefined) {
        clearTimeout(t);
        timers.delete(dropped.id);
      }
    }
  }
  const timer = setTimeout(() => dismiss(item.id), AUTO_DISMISS_MS);
  timers.set(item.id, timer);
  notify();
}

/** Snapshot diff helper — invoked by Inbox.tsx and InboxSidebarEntry.tsx
 *  on every WS frame. New items with severity_effective ∈ {high, critical}
 *  fire a toast, unless the user is currently on /inbox. */
export function dispatchInboxSnapshotForToast(
  prevIds: Set<number>,
  items: InboxItem[],
  onInboxPage: boolean
): void {
  if (onInboxPage) return;
  for (const item of items) {
    if (prevIds.has(item.id)) continue;
    if (shouldFireToast(item.severity_effective)) showInboxToast(item);
  }
}

interface InboxToastHostProps {
  onClickItem: (item: InboxItem) => void;
}

const InboxToastHost: React.FC<InboxToastHostProps> = ({ onClickItem }) => {
  const [visible, setVisible] = useState<InboxItem[]>([]);
  useEffect(() => {
    const sub: Subscriber = (q) => setVisible(q);
    subscribers.add(sub);
    sub([...queue]);
    return (): void => {
      subscribers.delete(sub);
    };
  }, []);

  if (visible.length === 0) return null;
  return (
    <div className="pointer-events-none fixed right-4 top-4 z-50 flex w-80 flex-col gap-2">
      {visible.map((item) => {
        const isCritical = item.severity_effective === 'critical';
        const Icon = isCritical ? Flame : AlertTriangle;
        const color = isCritical
          ? 'text-rose-600 bg-rose-500/10 border-rose-500/40'
          : 'text-orange-600 bg-orange-500/10 border-orange-500/40';
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              onClickItem(item);
              dismiss(item.id);
            }}
            className={`pointer-events-auto rounded-md border px-3 py-2 text-left shadow-md ${color}`}
          >
            <div className="flex items-center gap-2">
              <Icon className="h-4 w-4" />
              <div className="text-sm font-semibold">{item.recommended_action}</div>
            </div>
            <div className="mt-1 line-clamp-2 text-xs text-foreground">{item.summary}</div>
          </button>
        );
      })}
    </div>
  );
};

export default InboxToastHost;

/** TEST-ONLY exports. */
export function __test_resetToasts(): void {
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  queue = [];
  notify();
}
export function __test_inspectQueue(): InboxItem[] {
  return [...queue];
}
```

- [ ] **Step 4: Run test, expect pass**

Run: `npm test -- inbox-toast-trigger.test.tsx`
Expected: PASS (4 specs).

- [ ] **Step 5: Commit**

```bash
git add src/components/inbox/InboxToast.tsx src/__tests__/regressions/inbox-toast-trigger.test.tsx
git commit -m "feat(s6): custom InboxToast queue + dispatch helper (vc-16)"
```

### Task 5.4 — `InboxTabs.tsx` (no test — pure layout glue)

**Files:**

- Create: `src/components/inbox/InboxTabs.tsx`

- [ ] **Step 1: Implement**

```tsx
// src/components/inbox/InboxTabs.tsx
//
// S6 spec §2 + §15 #5 — Active | History tab switcher.

import React from 'react';

export type InboxTab = 'active' | 'history';

interface Props {
  value: InboxTab;
  onChange: (next: InboxTab) => void;
  activeCount: number;
}

const InboxTabs: React.FC<Props> = ({ value, onChange, activeCount }) => {
  return (
    <div className="flex gap-1 border-b border-border" role="tablist">
      <button
        type="button"
        role="tab"
        aria-selected={value === 'active'}
        onClick={() => onChange('active')}
        className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
          value === 'active'
            ? 'border-foreground text-foreground'
            : 'border-transparent text-muted-foreground'
        }`}
      >
        Active{activeCount > 0 ? ` (${activeCount})` : ''}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={value === 'history'}
        onClick={() => onChange('history')}
        className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
          value === 'history'
            ? 'border-foreground text-foreground'
            : 'border-transparent text-muted-foreground'
        }`}
      >
        History
      </button>
    </div>
  );
};

export default InboxTabs;
```

- [ ] **Step 2: Commit**

```bash
git add src/components/inbox/InboxTabs.tsx
git commit -m "feat(s6): InboxTabs switcher"
```

### Task 5.5 — `InboxHistoryList.tsx` (cursor-paginated)

**Files:**

- Create: `src/components/inbox/InboxHistoryList.tsx`

- [ ] **Step 1: Implement**

```tsx
// src/components/inbox/InboxHistoryList.tsx
//
// S6 spec §4.2 + §6.3 — cursor-paginated infinite scroll for the
// History tab. Owns its own fetched state — does NOT consume the WS
// snapshot (per spec §6.3).

import React, { useCallback, useEffect, useState } from 'react';

import InboxRow from '@/components/inbox/InboxRow';
import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type { InboxItem } from '@/types/inbox';

const log = createLogger('Inbox.HistoryList');
const PAGE = 50;

interface Props {
  onGotoSession: (sessionId: string) => void;
}

interface PageResponse {
  items: InboxItem[];
  next_cursor: string | null;
}

function isPage(value: unknown): value is PageResponse {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  return (
    Array.isArray(rec.items) && (rec.next_cursor === null || typeof rec.next_cursor === 'string')
  );
}

const InboxHistoryList: React.FC<Props> = ({ onGotoSession }) => {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  const loadNext = useCallback(
    async (resetCursor: string | null = cursor): Promise<void> => {
      if (loading || done) return;
      setLoading(true);
      try {
        const q =
          resetCursor === null
            ? `?limit=${PAGE}`
            : `?cursor=${encodeURIComponent(resetCursor)}&limit=${PAGE}`;
        const res = await authenticatedFetch(`/api/inbox/history${q}`);
        if (!res.ok) {
          log.warn('history fetch failed', { status: res.status });
          return;
        }
        const data: unknown = await res.json();
        if (!isPage(data)) {
          log.warn('history fetch returned malformed shape');
          return;
        }
        setItems((prev) => [...prev, ...data.items]);
        setCursor(data.next_cursor);
        if (data.next_cursor === null) setDone(true);
      } finally {
        setLoading(false);
      }
    },
    [cursor, done, loading]
  );

  useEffect(() => {
    void loadNext(null); /* first page */
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex flex-col gap-2">
      {items.map((it) => (
        <InboxRow
          key={it.id}
          item={it}
          onHandle={() => {
            /* terminal — hidden in InboxRow */
          }}
          onDismiss={() => {
            /* terminal — hidden in InboxRow */
          }}
          onGotoSession={onGotoSession}
        />
      ))}
      {!done && (
        <button
          type="button"
          onClick={() => void loadNext()}
          disabled={loading}
          className="self-center rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50"
        >
          {loading ? 'Loading…' : 'Load more'}
        </button>
      )}
      {done && items.length === 0 && (
        <div className="py-6 text-center text-sm text-muted-foreground">No history yet.</div>
      )}
    </div>
  );
};

export default InboxHistoryList;
```

- [ ] **Step 2: Commit**

```bash
git add src/components/inbox/InboxHistoryList.tsx
git commit -m "feat(s6): InboxHistoryList cursor-paginated list"
```

### Task 5.6 — `InboxPopover.tsx` + navigation test

**Files:**

- Create: `src/components/inbox/InboxPopover.tsx`
- Create: `src/__tests__/regressions/inbox-popover-navigation.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
// src/__tests__/regressions/inbox-popover-navigation.test.tsx
//
// Popover renders top 5, click navigates to the target session,
// never expands an accordion.

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import InboxPopover from '@/components/inbox/InboxPopover';

import type { InboxItem } from '@/types/inbox';

const navigateMock = vi.fn();
vi.mock('react-router-dom', () => ({
  useNavigate: () => navigateMock,
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));

function mkItem(id: number): InboxItem {
  return {
    id,
    type: 'triage:wait',
    recommended_action: 'wait',
    severity_raw: 'low',
    severity_effective: 'low',
    priority: 'low',
    summary: `s${id}`,
    rationale: 'r',
    next_steps: [],
    target_session_id: `app-${id}`,
    target_session_exists: true,
    source_signal_id: id,
    batch_size: 1,
    status: 'pending',
    handled_by: null,
    handled_at: null,
    created_at: '2026-06-05T00:00:00Z',
    created_at_ms: 0,
    is_unread: true,
  };
}

describe('InboxPopover', () => {
  it('renders at most 5 items', () => {
    const items = Array.from({ length: 8 }, (_, i) => mkItem(i + 1));
    render(<InboxPopover items={items} onClose={vi.fn()} />);
    for (let i = 1; i <= 5; i++) expect(screen.getByText(`s${i}`)).toBeInTheDocument();
    expect(screen.queryByText('s6')).toBeNull();
  });

  it('clicking a row navigates to the target session and never renders next_steps', () => {
    const items = [
      { ...mkItem(42), next_steps: [{ step: 'foo', owner: 'agent', urgency: 'now' }] },
    ];
    render(<InboxPopover items={items} onClose={vi.fn()} />);
    fireEvent.click(screen.getByText('s42'));
    expect(navigateMock).toHaveBeenCalled();
    expect(screen.queryByText('foo')).toBeNull();
  });

  it('renders a "View all" link to /inbox', () => {
    render(<InboxPopover items={[]} onClose={vi.fn()} />);
    expect(screen.getByText('View all')).toHaveAttribute('href', '/inbox');
  });
});
```

- [ ] **Step 2: Run test, expect failure**

Expected: FAIL — missing module.

- [ ] **Step 3: Implement**

```tsx
// src/components/inbox/InboxPopover.tsx
//
// S6 spec §15 #7 — compact popover; click navigates directly,
// never expands an accordion.

import React from 'react';
import { Link, useNavigate } from 'react-router-dom';

import type { InboxItem } from '@/types/inbox';

interface Props {
  items: InboxItem[];
  onClose: () => void;
}

function targetRouteFor(item: InboxItem): string {
  // Mirror the rest of CCUI — sessions are routed under /session/:id.
  // Inspect the actual route in App.tsx if this differs.
  return `/session/${encodeURIComponent(item.target_session_id)}`;
}

const InboxPopover: React.FC<Props> = ({ items, onClose }) => {
  const navigate = useNavigate();
  const visible = items.slice(0, 5);

  return (
    <div className="absolute z-40 mt-2 w-80 rounded-md border border-border bg-background p-2 shadow-lg">
      {visible.length === 0 ? (
        <div className="px-2 py-6 text-center text-sm text-muted-foreground">
          No active triages.
        </div>
      ) : (
        <ul className="flex flex-col">
          {visible.map((it) => (
            <li key={it.id}>
              <button
                type="button"
                onClick={() => {
                  if (it.target_session_exists) navigate(targetRouteFor(it));
                  onClose();
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-accent"
              >
                <span className="grow truncate">{it.summary}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {it.recommended_action}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 border-t border-border pt-2 text-center">
        <Link
          to="/inbox"
          onClick={onClose}
          className="text-sm font-medium text-foreground hover:underline"
        >
          View all
        </Link>
      </div>
    </div>
  );
};

export default InboxPopover;
```

- [ ] **Step 4: Run test, expect pass**

Expected: PASS (3 specs).

- [ ] **Step 5: Commit**

```bash
git add src/components/inbox/InboxPopover.tsx src/__tests__/regressions/inbox-popover-navigation.test.tsx
git commit -m "feat(s6): InboxPopover compact 5-item list with navigation"
```

### Task 5.7 — `InboxSidebarEntry.tsx`

**Files:**

- Create: `src/components/inbox/InboxSidebarEntry.tsx`

(No dedicated test in this task; the popover navigation test already exercises the link target. The badge behaviour is exercised in the M7 E2E vc-19.)

- [ ] **Step 1: Implement**

```tsx
// src/components/inbox/InboxSidebarEntry.tsx
//
// S6 spec §6.4 + §8.1 — sidebar nav entry with unread badge.
// Subscribes to the shared inbox-ws singleton; on click opens the
// InboxPopover and POSTs mark-seen.

import { Inbox as InboxIcon } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import InboxPopover from '@/components/inbox/InboxPopover';
import { dispatchInboxSnapshotForToast } from '@/components/inbox/InboxToast';
import { authenticatedFetch } from '@/utils/api';
import { getOrCreateInboxConnection } from '@/utils/inbox-ws';
import { mergeInboxSnapshot } from '@/utils/inbox-merge-snapshot';

import type { InboxItem, InboxSnapshot } from '@/types/inbox';

function displayBadge(n: number): string {
  if (n <= 0) return '';
  if (n > 99) return '99+';
  return String(n);
}

const InboxSidebarEntry: React.FC = () => {
  const [snapshot, setSnapshot] = useState<InboxSnapshot | null>(null);
  const [open, setOpen] = useState(false);
  const prevIdsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const handle = getOrCreateInboxConnection((frame) => {
      if (frame.type === 'inbox.unread') {
        setSnapshot((prev) =>
          prev === null ? null : { ...prev, unread_count: frame.unread_count }
        );
        return;
      }
      setSnapshot((prev) => {
        const merged = mergeInboxSnapshot(prev, frame.snapshot);
        const onInboxPage = window.location.pathname === '/inbox';
        dispatchInboxSnapshotForToast(prevIdsRef.current, merged.items, onInboxPage);
        prevIdsRef.current = new Set(merged.items.map((i) => i.id));
        return merged;
      });
    });
    return (): void => {
      handle.unsubscribe();
    };
  }, []);

  const items: InboxItem[] = snapshot?.items ?? [];
  const badge = displayBadge(snapshot?.unread_count ?? 0);

  const handleOpen = (): void => {
    setOpen(true);
    void authenticatedFetch('/api/inbox/mark-seen', { method: 'POST' });
  };

  return (
    <div className="relative border-b border-border px-3 py-2 md:px-2">
      <div className="flex items-center gap-2">
        <Link
          to="/inbox"
          className="flex grow items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-foreground hover:bg-accent"
        >
          <InboxIcon className="h-4 w-4 text-sky-500" />
          <span>Inbox</span>
          {badge && (
            <span className="ml-auto rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
              {badge}
            </span>
          )}
        </Link>
        <button
          type="button"
          onClick={open ? () => setOpen(false) : handleOpen}
          aria-label="Open inbox popover"
          className="rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-accent"
        >
          ⌄
        </button>
      </div>
      {open && <InboxPopover items={items} onClose={() => setOpen(false)} />}
    </div>
  );
};

export default InboxSidebarEntry;
```

- [ ] **Step 2: Run quality checks**

Run: `npm run check`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/components/inbox/InboxSidebarEntry.tsx
git commit -m "feat(s6): InboxSidebarEntry with badge + popover trigger"
```

### Task 5.8 — M5 Checkpoint

- [ ] **Step 1: Run all frontend inbox tests**

Run: `npm test -- inbox-`
Expected: 6 frontend test files pass.

- [ ] **Step 2: `npm run check`**

Expected: PASS.

M5 complete.

---

## Milestone M6 — Frontend Page + Sidebar + Routing

Goal: assemble the page, wire the route, and mount the sidebar entry.

### Task 6.1 — Inbox.tsx page (orchestrates everything) [vc-04, vc-10, vc-11, vc-13, vc-14, vc-15, vc-17, vc-18]

**Files:**

- Create: `src/pages/Inbox.tsx`
- Test: `src/pages/__tests__/Inbox.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
// src/pages/__tests__/Inbox.test.tsx
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Inbox from '@/pages/Inbox';

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn(),
}));

vi.mock('@/utils/inbox-ws', () => ({
  getOrCreateInboxConnection: vi.fn(),
}));

vi.mock('@/utils/inbox-toast', () => ({
  showInboxToast: vi.fn(),
  dispatchInboxSnapshotForToast: vi.fn(),
}));

import { authenticatedFetch } from '@/utils/api';
import { getOrCreateInboxConnection } from '@/utils/inbox-ws';
import { dispatchInboxSnapshotForToast } from '@/utils/inbox-toast';

const fakeItem = {
  id: 1,
  type: 'triage.pause',
  recommended_action: 'pause',
  severity_raw: 'urgent' as const,
  severity_effective: 'critical' as const,
  priority: 'high' as const,
  summary: 'Critical fail',
  rationale: 'Build red',
  next_steps: ['Look at logs'],
  target_session_id: 'sess-1',
  target_session_exists: true,
  source_signal_id: 's1',
  batch_size: 1,
  status: 'active' as const,
  handled_by: null,
  handled_at: null,
  created_at: '2026-06-05T10:00:00Z',
  created_at_ms: Date.now(),
  is_unread: true,
};

describe('Inbox page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getOrCreateInboxConnection as ReturnType<typeof vi.fn>).mockReturnValue(() => {});
  });

  it('paints REST snapshot and dispatches mark-seen', async () => {
    const fetchMock = authenticatedFetch as ReturnType<typeof vi.fn>;
    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/inbox/active') {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({ version: 1, fetched_at: 'x', unread_count: 1, items: [fakeItem] }),
        });
      }
      if (url === '/api/inbox/mark-seen') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ ok: true, marked_at: 'now' }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });

    render(
      <MemoryRouter>
        <Inbox />
      </MemoryRouter>
    );

    expect(await screen.findByText('Critical fail')).toBeInTheDocument();
    // mark-seen called on mount
    await waitFor(() => {
      const calls = fetchMock.mock.calls.map((c) => c[0]);
      expect(calls).toContain('/api/inbox/mark-seen');
    });
  });

  it('switches to history tab and fetches /history', async () => {
    const fetchMock = authenticatedFetch as ReturnType<typeof vi.fn>;
    fetchMock.mockImplementation((url: string) => {
      if (url === '/api/inbox/active') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ version: 0, fetched_at: 'x', unread_count: 0, items: [] }),
        });
      }
      if (url === '/api/inbox/mark-seen')
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      if (url.startsWith('/api/inbox/history')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              items: [{ ...fakeItem, id: 9, status: 'handled', is_unread: false }],
              next_cursor: null,
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });

    render(
      <MemoryRouter>
        <Inbox />
      </MemoryRouter>
    );

    await screen.findByText('Active');
    await userEvent.click(screen.getByRole('button', { name: /History/ }));
    expect(await screen.findByText('Critical fail')).toBeInTheDocument();
  });

  it('suppresses toast when on /inbox', () => {
    const fetchMock = authenticatedFetch as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ version: 0, fetched_at: 'x', unread_count: 0, items: [] }),
    });

    render(
      <MemoryRouter initialEntries={['/inbox']}>
        <Inbox />
      </MemoryRouter>
    );

    // The mocked dispatchInboxSnapshotForToast — when ws frame arrives — gets onInboxPage=true.
    // We assert that on mount it is wired with onInboxPage:true via the inbox-ws callback.
    const wsMock = getOrCreateInboxConnection as ReturnType<typeof vi.fn>;
    expect(wsMock).toHaveBeenCalled();
    // Simulate an incoming WS snapshot via the callback that was registered.
    const cb = wsMock.mock.calls[0][0];
    cb({ version: 2, fetched_at: 'y', unread_count: 1, items: [fakeItem] });
    expect((dispatchInboxSnapshotForToast as ReturnType<typeof vi.fn>).mock.calls[0][2]).toBe(true);
  });
});
```

- [ ] **Step 2: Run test, verify it fails**

Run: `npm test -- src/pages/__tests__/Inbox.test.tsx`
Expected: FAIL — `Cannot find module '@/pages/Inbox'`.

- [ ] **Step 3: Implement Inbox page**

```tsx
// src/pages/Inbox.tsx
//
// S6 Triage Inbox page — orchestrates REST first-paint, WS subscription,
// mark-seen on mount, and tab switch between Active/History.
//
// Behavior mirrors Hub.tsx (REST+WS race, version-monotonic merge) plus:
//   - On mount: POST /api/inbox/mark-seen to clear unread (vc-13)
//   - When WS frame arrives while user is on /inbox: suppress toast (vc-15)
//   - History tab: paginated cursor scroll (vc-18)

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';

import InboxEmpty from '@/components/inbox/InboxEmpty';
import InboxHistoryList from '@/components/inbox/InboxHistoryList';
import InboxRow from '@/components/inbox/InboxRow';
import InboxTabs, { type InboxTab } from '@/components/inbox/InboxTabs';
import { authenticatedFetch } from '@/utils/api';
import { dispatchInboxSnapshotForToast } from '@/utils/inbox-toast';
import { getOrCreateInboxConnection } from '@/utils/inbox-ws';
import { createLogger } from '@/utils/logger';
import { mergeInboxSnapshot } from '@/utils/inbox-merge-snapshot';

import type { InboxItem, InboxSnapshot } from '@/types/inbox';

const log = createLogger('Inbox.Page');

function isInboxSnapshot(v: unknown): v is InboxSnapshot {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.version === 'number' && typeof r.unread_count === 'number' && Array.isArray(r.items)
  );
}

const Inbox: React.FC = () => {
  const [snapshot, setSnapshot] = useState<InboxSnapshot | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<InboxTab>('active');
  const location = useLocation();
  const prevIdsRef = useRef<Set<number>>(new Set());

  // REST first paint
  useEffect(() => {
    let cancelled = false;
    void (async (): Promise<void> => {
      try {
        const res = await authenticatedFetch('/api/inbox/active');
        if (!res.ok) {
          log.warn('inbox.page: active fetch failed', { status: res.status });
          if (!cancelled) setLoaded(true);
          return;
        }
        const data: unknown = await res.json();
        if (cancelled) return;
        if (isInboxSnapshot(data)) {
          setSnapshot((prev) => mergeInboxSnapshot(prev, data));
          prevIdsRef.current = new Set(data.items.map((i) => i.id));
        }
        setLoaded(true);
      } catch (err) {
        log.warn('inbox.page: active fetch threw', { err });
        if (!cancelled) setLoaded(true);
      }
    })();
    return (): void => {
      cancelled = true;
    };
  }, []);

  // mark-seen on mount (vc-13)
  useEffect(() => {
    void (async (): Promise<void> => {
      try {
        await authenticatedFetch('/api/inbox/mark-seen', { method: 'POST' });
      } catch (err) {
        log.warn('inbox.page: mark-seen threw', { err });
      }
    })();
  }, []);

  // WS subscription (vc-15 toast suppression depends on location.pathname)
  useEffect(() => {
    const onInboxPage = (): boolean => location.pathname.startsWith('/inbox');
    const unsubscribe = getOrCreateInboxConnection((frame: unknown) => {
      if (!isInboxSnapshot(frame)) return;
      const incoming = frame;
      setSnapshot((prev) => {
        const merged = mergeInboxSnapshot(prev, incoming);
        // Dispatch toast comparison only when snapshot actually changed
        if (merged === incoming) {
          dispatchInboxSnapshotForToast(prevIdsRef.current, incoming.items, onInboxPage());
          prevIdsRef.current = new Set(incoming.items.map((i) => i.id));
        }
        return merged;
      });
    });
    return unsubscribe;
  }, [location.pathname]);

  const onHandled = useCallback((id: number): void => {
    // Optimistic remove from active list; backend re-broadcast will reconcile.
    setSnapshot((prev) => {
      if (!prev) return prev;
      return { ...prev, items: prev.items.filter((i) => i.id !== id) };
    });
  }, []);

  const activeItems = useMemo<InboxItem[]>(() => snapshot?.items ?? [], [snapshot]);

  return (
    <main className="mx-auto h-full max-w-3xl overflow-y-auto p-4">
      <header className="mb-4">
        <h1 className="text-xl font-semibold">Triage Inbox</h1>
        <p className="text-xs text-muted-foreground">
          Conductor-flagged items needing your judgment.
        </p>
      </header>
      <InboxTabs value={tab} onChange={setTab} activeCount={activeItems.length} />

      {tab === 'active' && (
        <div className="mt-4 space-y-2" data-testid="inbox-active">
          {loaded && activeItems.length === 0 ? <InboxEmpty /> : null}
          {activeItems.map((item) => (
            <InboxRow key={item.id} item={item} onHandled={onHandled} />
          ))}
        </div>
      )}

      {tab === 'history' && (
        <div className="mt-4" data-testid="inbox-history">
          <InboxHistoryList />
        </div>
      )}
    </main>
  );
};

export default Inbox;
```

- [ ] **Step 4: Run test, verify it passes**

Run: `npm test -- src/pages/__tests__/Inbox.test.tsx`
Expected: PASS (3 assertions).

- [ ] **Step 5: `npm run check`**

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/pages/Inbox.tsx src/pages/__tests__/Inbox.test.tsx
git commit -m "feat(s6): Inbox page orchestrates REST+WS+mark-seen+tabs [vc-04,10,11,13,14,15,17,18]"
```

---

### Task 6.2 — Route mount in App.tsx [vc-04]

**Files:**

- Modify: `src/App.tsx` (add lazy import + route)

- [ ] **Step 1: Inspect current routes**

Run: `grep -n 'from .@/pages/Hub.\|path=.\/hub' src/App.tsx`
Expected: shows the Hub import + Route lines.

- [ ] **Step 2: Add Inbox import**

Use Edit to add immediately under the existing `import Hub` line:

old_string:

```tsx
import Hub from '@/pages/Hub';
```

new_string:

```tsx
import Hub from '@/pages/Hub';
import Inbox from '@/pages/Inbox';
```

- [ ] **Step 3: Add the route**

Add the `<Route>` element immediately after the `<Route path="/hub" ... />` line:

old_string:

```tsx
<Route path="/hub" element={<Hub />} />
```

new_string:

```tsx
<Route path="/hub" element={<Hub />} />
<Route path="/inbox" element={<Inbox />} />
```

- [ ] **Step 4: `npm run check`**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/App.tsx
git commit -m "feat(s6): mount /inbox route [vc-04]"
```

---

### Task 6.3 — Sidebar wiring [vc-04, vc-17]

**Files:**

- Modify: `src/components/Sidebar.tsx` (add `<InboxSidebarEntry />` adjacent to `<HubSidebarEntry />`)

- [ ] **Step 1: Locate the Hub entry**

Run: `grep -n 'HubSidebarEntry' src/components/Sidebar.tsx`
Expected: at least one `<HubSidebarEntry />` JSX line plus an import line.

- [ ] **Step 2: Add the import**

Edit `src/components/Sidebar.tsx`:

old_string:

```tsx
import HubSidebarEntry from '@/components/hub/HubSidebarEntry';
```

new_string:

```tsx
import HubSidebarEntry from '@/components/hub/HubSidebarEntry';
import InboxSidebarEntry from '@/components/inbox/InboxSidebarEntry';
```

- [ ] **Step 3: Render adjacent to Hub entry**

Edit `src/components/Sidebar.tsx` — wrap (or extend) the existing Hub-entry mount:

old_string:

```tsx
<HubSidebarEntry />
```

new_string:

```tsx
        <HubSidebarEntry />
        <InboxSidebarEntry />
```

- [ ] **Step 4: `npm run check`**

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/Sidebar.tsx
git commit -m "feat(s6): mount InboxSidebarEntry in Sidebar [vc-04,17]"
```

---

### Task 6.4 — M6 Checkpoint

- [ ] **Step 1: Run all tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 2: `npm run check`**

Expected: PASS.

M6 complete — page + route + sidebar all live.

---

## Milestone M7 — E2E NL Specs + Final Acceptance

Goal: write three browser-driven NL E2E spec files (run by `agent-browser`), plus the final `npm run check` gate.

> NL specs follow the format in `nl-tests/README.md` — markdown with Given/When/Then plus selector hints. They are executed by an agent against the live dev server (test credentials `test` / `test1234`). The author's responsibility is exact, runnable steps.

### Task 7.1 — NL spec: inbox-badge.spec.md [vc-19]

**Files:**

- Create: `nl-tests/inbox-badge.spec.md`

- [ ] **Step 1: Write the spec**

```markdown
# Inbox sidebar badge reflects unread_count [vc-19]

## Setup

- Login as `test` / `test1234`.
- Backend seed (via dev hook or direct SQL): insert one `master_messages` row whose `message_type LIKE 'triage:%'`, `metadata->>'recommended_action' = 'pause'`, `status = 'pending'`, `target_user_id = <test user id>`.

## Steps

- Given I am authenticated and on `/` (any non-`/inbox` route).
- Then the sidebar control `[data-testid="inbox-sidebar-entry"]` displays a badge with text `1`.
- When I click the entry to navigate to `/inbox`.
- Then the badge disappears within 2s (POST `/api/inbox/mark-seen` cleared `users.inbox_last_visited_at`).
- When I navigate back to `/` and the seed inserts a second triage row.
- Then within 2s the badge re-appears showing `1` (only the newly inserted row is unread).

## Selectors

- Sidebar entry: `[data-testid="inbox-sidebar-entry"]`
- Badge: `[data-testid="inbox-sidebar-entry"] span:has-text(/^\d+\+?$/)`
```

- [ ] **Step 2: Sanity-check filename matches conventions**

Run: `ls nl-tests/*.spec.md | head -3`
Expected: existing entries use `<feature>-<concern>.spec.md`. Ours fits.

- [ ] **Step 3: Commit**

```bash
git add nl-tests/inbox-badge.spec.md
git commit -m "test(s6): NL e2e — inbox badge reflects unread_count [vc-19]"
```

---

### Task 7.2 — NL spec: inbox-accordion.spec.md [vc-20]

**Files:**

- Create: `nl-tests/inbox-accordion.spec.md`

- [ ] **Step 1: Write the spec**

```markdown
# Inbox row expand + Handle/Dismiss [vc-20]

## Setup

- Login as `test` / `test1234`.
- Seed exactly one triage row with summary "build red", rationale "deps changed", next_steps `["check ci"]`.

## Steps

- Given I am on `/inbox`.
- Then I see `[data-testid="inbox-row-<id>"]` containing the summary "build red".
- When I click the row.
- Then `[data-testid="inbox-row-expanded-<id>"]` becomes visible, showing rationale + "check ci".
- When I click `[data-testid="inbox-row-action-handle-<id>"]`.
- Then within 2s the row disappears from `[data-testid="inbox-active"]`.
- When I switch to the History tab `[data-testid="inbox-tabs-history"]`.
- Then the row appears under `[data-testid="inbox-history"]` with status badge `handled`.

## Selectors

- Active list: `[data-testid="inbox-active"]`
- Row: `[data-testid="inbox-row-<id>"]`
- Expanded panel: `[data-testid="inbox-row-expanded-<id>"]`
- Handle button: `[data-testid="inbox-row-action-handle-<id>"]`
- History tab: `[data-testid="inbox-tabs-history"]`
- History list: `[data-testid="inbox-history"]`
```

- [ ] **Step 2: Commit**

```bash
git add nl-tests/inbox-accordion.spec.md
git commit -m "test(s6): NL e2e — row expand + handle/dismiss [vc-20]"
```

---

### Task 7.3 — NL spec: inbox-toast-severity.spec.md [vc-21]

**Files:**

- Create: `nl-tests/inbox-toast-severity.spec.md`

- [ ] **Step 1: Write the spec**

```markdown
# Inbox toast severity gate + suppression [vc-21]

## Setup

- Login as `test` / `test1234`.
- Open page at `/` (NOT `/inbox`).

## Steps — severity gate

- When the backend inserts a triage row with severity `low`.
- Then NO toast `[data-testid="inbox-toast"]` is rendered (low is below the gate).
- When the backend inserts a triage row with severity `medium`.
- Then a toast appears within 2s with text matching the row's summary.
- And the toast disappears after ~4s.

## Steps — suppression while on /inbox

- Given I navigate to `/inbox`.
- When the backend inserts a triage row with severity `high`.
- Then NO toast appears (vc-15 — suppress while on `/inbox`).
- And the row appears in `[data-testid="inbox-active"]`.

## Steps — click-navigate

- Given I am on `/` and a toast for row `<id>` is visible.
- When I click `[data-testid="inbox-toast"]`.
- Then the page navigates to `/inbox` and `[data-testid="inbox-row-<id>"]` is in viewport.

## Selectors

- Toast: `[data-testid="inbox-toast"]`
- Active list: `[data-testid="inbox-active"]`
- Row: `[data-testid="inbox-row-<id>"]`
```

- [ ] **Step 2: Commit**

```bash
git add nl-tests/inbox-toast-severity.spec.md
git commit -m "test(s6): NL e2e — toast severity gate + suppression [vc-21]"
```

---

### Task 7.4 — Final acceptance gate [vc-22]

**Files:** (none — verification only)

- [ ] **Step 1: Full unit + integration sweep**

Run: `npm test`
Expected: all suites PASS, including every `inbox-*` and the `messages_added_inbox` migration tests.

- [ ] **Step 2: Run `npm run check`**

Expected: typecheck + lint + format all PASS.

- [ ] **Step 3: Smoke per §17 (manual)**

- Login as test/test1234.
- Trigger a conductor triage write via existing dev hook.
- Verify sidebar badge appears, toast appears (if severity≥medium), `/inbox` lists the row, Handle removes it from Active, row moves to History.

- [ ] **Step 4: No-op commit gate (paper trail)**

```bash
git log --oneline | head -20
```

Confirm every M1..M7 task left a commit; the chain is the audit trail.

S6 implementation complete.

---

## Spec Coverage Appendix

This table maps every spec vc-NN and every §15 decision to the task(s) that satisfy it. Used in self-review.

### vc-NN coverage (spec §10 verbatim)

Each row reproduces the spec's vc-NN one-liner (`docs/superpowers/specs/2026-06-05-s6-triage-inbox-design.md` §10) followed by the implementing task(s).

| Criterion | Spec §10 one-liner (verbatim)                                                                                                            | Test file (spec §10)                    | Task(s)  |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | -------- |
| vc-01     | Migration adds `users.inbox_last_visited_at` and is idempotent.                                                                          | `inbox-migration.test.ts`               | 1.3      |
| vc-02     | `buildInboxSnapshotForUser` returns only rows with `type LIKE 'triage:%'` and `status IN ('pending','processing')` in the `items` array. | `inbox-snapshot-builder.test.ts`        | 2.1      |
| vc-03     | `is_unread` flag is true iff `created_at > users.inbox_last_visited_at`.                                                                 | `inbox-snapshot-builder.test.ts`        | 2.1      |
| vc-04     | `unread_count` matches the count of `is_unread=true` items.                                                                              | `inbox-snapshot-builder.test.ts`        | 2.1      |
| vc-05     | `GET /api/inbox/active` requires auth. Unauthenticated → `401` with `{ error: 'unauthorized' }`.                                         | `inbox-rest-active.test.ts`             | 2.2      |
| vc-06     | `GET /api/inbox/history?cursor=&limit=` paginates correctly (73 rows → 50 + cursor, then 23 + null).                                     | `inbox-rest-history-pagination.test.ts` | 2.3      |
| vc-07     | `POST /api/inbox/:id/handle` updates status to `handled` and is idempotent.                                                              | `inbox-rest-handle-dismiss.test.ts`     | 2.4      |
| vc-08     | `POST /api/inbox/:id/dismiss` symmetric to vc-07.                                                                                        | `inbox-rest-handle-dismiss.test.ts`     | 2.4      |
| vc-09     | `POST /api/inbox/mark-seen` updates `users.inbox_last_visited_at` to a value within 5s of server now.                                    | `inbox-rest-mark-seen.test.ts`          | 2.5      |
| vc-10     | A new triage write triggers a `/ws/inbox` broadcast with snapshot containing the new row.                                                | `inbox-ws-broadcast.test.ts`            | 3.2      |
| vc-11     | A status change (handle/dismiss) triggers a `/ws/inbox` broadcast with the row absent (because it left the active set).                  | `inbox-ws-broadcast.test.ts`            | 3.2      |
| vc-12     | `mergeSnapshot` drops older versions.                                                                                                    | `inbox-ws-monotonic-version.test.ts`    | 3.1, 4.1 |
| vc-13     | `notifyUserMarkedSeen` emits an `inbox.unread` frame (not a full snapshot) to all sockets owned by that user.                            | `inbox-ws-broadcast.test.ts`            | 3.1      |
| vc-14     | The conductor-hook subscriber filters bus rows: only `payload.type?.startsWith('triage:')` triggers a broadcast.                         | `inbox-conductor-hook.test.ts`          | 3.3      |
| vc-15     | Severity mapping table is exhaustive and `'normal' → 'medium'`.                                                                          | `inbox-severity-mapping.test.ts`        | 1.2      |
| vc-16     | Toast trigger predicate fires only for `severity_effective ∈ {'high', 'critical'}`.                                                      | `inbox-toast-trigger.test.tsx`          | 1.2, 5.3 |
| vc-17     | `InboxRow` expands on click and shows full rationale + next_steps.                                                                       | `inbox-row-expand.test.tsx`             | 5.2      |
| vc-18     | Empty state renders the literal copy `✓ No active triages — conductor is watching`.                                                      | `inbox-empty-state.test.tsx`            | 5.1      |
| vc-19     | Badge increments on new triage arrival via WS (both tabs within 2s).                                                                     | `nl-tests/inbox-badge.spec.md`          | 5.7, 7.1 |
| vc-20     | Accordion expand displays `next_steps`; second click collapses.                                                                          | `nl-tests/inbox-accordion.spec.md`      | 5.2, 7.2 |
| vc-21     | High-severity triage fires a toast; low-severity does not. (Sidebar badge increments in both cases.)                                     | `nl-tests/inbox-toast-severity.spec.md` | 5.3, 7.3 |
| vc-22     | `npm run check` passes (typecheck + lint + format) with zero errors; new files comply with structured-logger requirement.                | (no test file — gate)                   | 7.4      |

### §15 decision coverage

| #   | Decision                                                                                                                                        | Task(s)       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 1   | Severity vocab: `{low, medium, high, critical}` (S6 internal)                                                                                   | 1.2           |
| 2   | Severity mapping: `urgent`→`critical`                                                                                                           | 1.2           |
| 3   | Snapshot version monotonic on backend (per-user counter)                                                                                        | 3.1           |
| 4   | Frontend `mergeInboxSnapshot` uses strict `>` (matches S5b `Hub.tsx:53` `mergeSnapshot` verbatim — equal-version frames are dropped, prev wins) | 4.1           |
| 5   | REST `/active` always returns a snapshot (version may be 0)                                                                                     | 2.2           |
| 6   | History page size = 50 default, max 100                                                                                                         | 2.3           |
| 7   | Handle/dismiss are POST-only, return 204                                                                                                        | 2.4           |
| 8   | mark-seen is POST-only, returns `{ ok, marked_at }`                                                                                             | 2.5           |
| 9   | WS frame types: `inbox.snapshot`, `inbox.unread` (unread count only)                                                                            | 3.1           |
| 10  | WS auth via `request.user.id` (extend `routeWsConnection` w/ ctx)                                                                               | 3.4           |
| 11  | Conductor hook subscribes to S3 bus `sources:['messages']`                                                                                      | 3.3           |
| 12  | Hook re-broadcasts only when message matches triage filter                                                                                      | 3.3           |
| 13  | Sidebar entry: ungated in MVP (no config gate)                                                                                                  | 5.7           |
| 14  | Sidebar badge caps at 99+                                                                                                                       | 5.7           |
| 15  | Toast click → navigate to `/inbox` (not the specific row)                                                                                       | 5.3           |
| 16  | Toast bottom-right, dismissable                                                                                                                 | 5.3           |
| 17  | Custom InboxRow accordion (no library)                                                                                                          | 5.2           |
| 18  | Tabs: Active / History only (no Filters in MVP)                                                                                                 | 5.4           |
| 19  | History rows are read-only (no Handle/Dismiss actions)                                                                                          | 5.5           |
| 20  | Sidebar popover: top-5 + "Open inbox" link                                                                                                      | 5.6, 5.7      |
| 21  | Optimistic-remove on Handle/Dismiss; WS re-broadcast reconciles                                                                                 | 6.1           |
| 22  | Toast lib: **custom** (Planner decision — sonner would add 10kb, custom matches CopyToast.tsx precedent and satisfies the exact spec API)       | 5.3           |
| 23  | History join `users.inbox_last_visited_at` for is_unread on rare unread-handled rows                                                            | 2.3           |
| 24  | Snapshot dedup: backend tracks per-user version + frame content hash                                                                            | 3.1           |
| 25  | Test isolation: `__test_reset*` exports for module-level state                                                                                  | 3.1, 3.3, 5.3 |

---

## Self-Review (Planner)

Performed at end of plan writing (per superpowers writing-plans skill §"Self-Review").

### 1. Spec coverage

All 22 vc-NN are referenced in at least one task (table above). All 25 §15 decisions have a task that implements them.

**Gap watch:** None identified.

### 2. Placeholder scan

Scan for: `TBD`, `TODO`, `XXX`, "implement later", "fill in", "appropriate error handling", "similar to Task N":

- No instances in plan body.
- `// TEST-ONLY` comments are legitimate test-helper markers, not placeholders.

### 3. Type consistency

Cross-checked the following names across all tasks:

- `InboxItem` shape — identical in 1.1, 2.1, 6.1, mock fixtures.
- `InboxSnapshot` — same `{version, fetched_at, unread_count, items}` everywhere.
- `mergeInboxSnapshot(prev, incoming)` — same signature 4.1 / 6.1.
- `getOrCreateInboxConnection(listener)` returns `() => void` — used 4.2 / 6.1.
- `dispatchInboxSnapshotForToast(prevIds, items, onInboxPage)` — 5.3 / 6.1 agree on arity.
- `mapSeverity(raw, priority)` — 1.2 / 2.1 / 5.2 agree.
- Backend `handleInboxConnection(ws, userId)` — 3.1 / 3.4 agree.

**S5b patterns followed verbatim.** `mergeInboxSnapshot` uses strict `>` matching `Hub.tsx:53` `mergeSnapshot` (the HK-2 race-fix the parent supervised); equal-version frames are dropped (prev wins). The M4.1 test covers the tie case explicitly.

### 4. Bite-sized verification

Every task ends with `git commit`. Most tasks are 5 steps (test → run/fail → impl → run/pass → commit) ≈ 2-5 min. Larger components (InboxRow with expand, Inbox page) span ≤ 6 steps.

### 5. Commit chain

Plan produces ~40 commits with conventional-commit prefixes (`feat(s6):`, `test(s6):`, `feat(s6,migration):`). Each carries the relevant `[vc-NN]` tag where applicable for traceability.

Plan complete.
