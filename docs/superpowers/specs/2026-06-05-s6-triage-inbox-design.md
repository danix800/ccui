# S6: Triage Inbox UI

**Status:** design (approved 2026-06-05)
**Author:** main session, paired with user (brainstorm closed 2026-06-05)
**Depends on:** [S5 Conductor Session](./2026-06-05-s5-conductor-session-design.md), S5b Conductor Hub (`src/pages/Hub.tsx`)
**Roadmap:** [Conductor + Task Layer Roadmap](./2026-06-04-conductor-and-task-layer-roadmap.md) §6 row S6

---

## 1. Goal & Motivation

S5 (Conductor) writes structured `triage:*` rows into `master_messages` whenever a stuck signal is automatically triaged. Today those rows are invisible to the user — there is no surface in CCUI that lists them, marks them read, or routes a click into the target session.

S6 closes that loop by introducing a **push-notification surface** that complements S5b's **pull workbench**:

| Surface             | Question it answers                                                 | Update model                                                |
| ------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------- |
| S5b Hub (`/hub`)    | "Across all my sessions, what should I work on next?"               | Ranked snapshot, refreshed when conductor triggers a rerank |
| S6 Inbox (`/inbox`) | "What did the Conductor flag for my attention since I last looked?" | Append-only stream of triages with a per-user unread badge  |

The two are intentionally orthogonal: the Hub re-ranks _all_ tasks (some of which originated as `triage:*` rows, some as plain feature items, some as user signals); the Inbox is the _authoritative log_ of every conductor decision, including ones that the Hub may have de-prioritised out of view.

**Position in roadmap:** S0 → S6 closes the user-feedback half of the Conductor stack. After S6 ships, S7 (active intervention — abort/restart) becomes the next gating capability.

---

## 2. Scope

### In scope (MVP)

- A `/inbox` page rendered as a top-level navigation entry (sidebar) with a per-user unread badge.
- A popover (sidebar badge → click → compact list of latest 5) for quick triage navigation without a full page load.
- A toast notification for severity ∈ {`high`, `critical`} arriving over WS (`low`/`medium` only bump the badge silently).
- Two tabs on `/inbox`: **Active** (`pending` + `processing`, no pagination, capped by `MAX_PER_HOUR=20` upstream) and **History** (`handled` + `dismissed`, cursor paginated 50/page).
- Accordion rows on the page (click expands inline → rationale + `next_steps` + source breadcrumb + "Go to session" button).
- "Mark handled" and "Dismiss" buttons that transition `status` (last-write-wins).
- A per-user `lastSeenAt` field for unread tracking — additive migration on the existing `users` table.
- REST endpoints under `/api/inbox/*` (auth-gated via `authenticateToken`).
- A WebSocket channel `/ws/inbox` that pushes the full active-tab snapshot on every triage write and on every status change, using the S5b monotonic-version `mergeSnapshot` pattern.

### Out of scope (deferred)

- Any AI logic. S6 only renders what S5 has already written.
- Reads from `signal_bus` / `events` tables. The source signal is shown as a non-clickable text breadcrumb (`source_signal_id` + `batch_size` already live in `details`).
- Schema changes to `master_messages`. S6 queries the existing shape verbatim. The only DB write is the `users.inbox_last_visited_at` column add.
- A conductor health indicator. If the conductor is wedged it must write a meta-triage row; the Inbox is the surface, not the diagnostic.
- Bulk actions (multi-select handle/dismiss), filters (by severity, by source session), and re-sorting. Sort is fixed at `createdAt DESC`.
- A standalone signal-bus inspector. Spec §16 captures the deferral path.
- Triage edit / annotation. Status transitions are the only mutations.

---

## 3. Data Model

### 3.1 `master_messages` triage row (consumed verbatim)

S5's `writer.ts` (`server/services/conductor/writer.ts:29-71`) writes rows of this shape. S6 reads them; it does **not** write to this table.

```text
id                INTEGER PRIMARY KEY      // primary identifier used in REST paths
from_session_id   '__conductor__'          // sentinel — distinguishes conductor writes from human ones
from_project_path '/Users/.../.claude-code-ui/ai-master'
type              'triage:wait'            // 'triage:' + payload.recommended_action
                  | 'triage:abort_session'
                  | 'triage:escalate_to_user'
                  | 'triage:investigate'
                  | 'triage:merge_anyway'
                  | 'triage:other'
priority          'low' | 'normal' | 'high'   // payload.severity verbatim
                                              // (note: master_messages also allows 'urgent';
                                              //  the conductor never produces it today)
summary           TEXT                     // payload.rationale.slice(0, 200)
details           JSON string (see 3.2)
suggested_target  TEXT                     // payload.target_session_id
status            'pending' | 'processing' | 'handled' | 'dismissed'
handled_by        TEXT | NULL              // app_session_id of the human who acted, or 'inbox-ui'
handled_at        DATETIME | NULL
response          TEXT | NULL              // free-form note (S6 leaves NULL on plain handle/dismiss)
created_at        DATETIME                 // server local time
```

**Severity vocabulary mismatch (load-bearing).** The conductor produces `severity ∈ {high, normal, low}` (S5 spec §9 schema). The brainstorm-locked notification rule names `low` / `medium` / `high` / `critical`. S6 reconciles these as follows:

| `details.severity` (conductor) | `priority` column | S6 effective severity for notification |
| ------------------------------ | ----------------- | -------------------------------------- |
| `low`                          | `low`             | `low`                                  |
| `normal`                       | `normal`          | `medium`                               |
| `high`                         | `high`            | `high`                                 |
| (not produced today)           | `urgent`          | `critical`                             |

S6 reads the canonical severity from `details.severity` and falls back to `priority` if absent. The mapping above is hardcoded in `src/utils/inbox-severity.ts`. Toast trigger condition: effective severity ∈ {`high`, `critical`}.

### 3.2 `details` payload (consumed verbatim)

```json
{
  "source": "conductor",
  "source_signal_id": 4711,
  "source_signal_hash": "sha1-hex",
  "batch_size": 2,
  "triaged_at": "2026-06-05T07:21:09.000Z",
  "severity": "high",
  "recommended_action": "investigate",
  "target_session_id": "app-xxxx-...",
  "rationale": "Session has been idle for 11 minutes after a tool error storm; the pending diff is on a release branch.",
  "next_steps": [
    { "step": "Re-run the failing test in isolation", "owner": "agent", "urgency": "now" },
    {
      "step": "Notify release captain if still red after 5 min",
      "owner": "user",
      "urgency": "soon"
    }
  ]
}
```

`source`, `source_signal_id`, `source_signal_hash`, `batch_size`, `triaged_at` are S5 provenance fields; S6 only displays `source_signal_id` and `batch_size` in the breadcrumb. `next_steps` are read-only — no per-step action buttons.

### 3.3 `users.inbox_last_visited_at` migration (additive)

Single new column on the existing `users` table. Defined inline in `server/database/connection.ts` `runMigrations()` (mirror the existing `if (!userColNames.includes('xxx')) { ALTER TABLE users ADD COLUMN ... }` pattern; see `connection.ts:710-770` for analogues).

```sql
ALTER TABLE users ADD COLUMN inbox_last_visited_at INTEGER DEFAULT NULL;
-- unix-ms epoch; NULL means "never visited" → every active triage counts as unread.
```

No index — the column is read once per badge query, scoped to a single user row (PK lookup).

No new tables. No FK. No trigger.

### 3.4 Derived state

```text
unreadCount(userId)
  = SELECT count(*) FROM master_messages
    WHERE type LIKE 'triage:%'
      AND status IN ('pending','processing')
      AND created_at > COALESCE(
            (SELECT datetime(inbox_last_visited_at / 1000, 'unixepoch')
               FROM users WHERE id = ?),
            '1970-01-01'
          )
```

The mismatch between `master_messages.created_at` (DATETIME, server local time) and `inbox_last_visited_at` (unix-ms) is resolved at query time via SQLite's `datetime(... 'unixepoch')` conversion. **All comparisons happen in DATETIME space** — we never widen DATETIME to ms.

---

## 4. API Surface

All routes live under `/api/inbox/*` and are mounted with `authenticateToken` middleware, mirroring the Hub registration pattern (`server/index/api-routes.ts:614`). The route module is `server/routes/inbox.ts`. No `localhostOnly` gate — the inbox is a normal user surface.

### 4.1 `GET /api/inbox/active`

Returns the **full** active snapshot. No pagination — `MAX_PER_HOUR=20` upstream caps volume.

**Response**

```json
{
  "snapshot": {
    "version": 12, // monotonic; bumped on every status change or new triage
    "fetched_at": 1717566069000, // unix-ms server-now
    "unread_count": 3,
    "items": [
      {
        /* see 4.6 InboxItem */
      }
    ]
  }
}
```

**Errors:** `401` if unauthenticated. `500` on DB error.

### 4.2 `GET /api/inbox/history?cursor=<id?>&limit=<int?>`

Cursor-paginated history (status ∈ {`handled`, `dismissed`}). Default `limit=50`, max `limit=100`.

**Cursor semantics:** opaque string. Implementation: `cursor` is the `master_messages.id` of the **last** row returned in the previous page. First page omits cursor. The server query is `WHERE id < ? ORDER BY id DESC LIMIT ?`. Returns `next_cursor=null` when fewer than `limit` rows are returned.

**Response**

```json
{
  "items": [ { /* InboxItem */ } ],
  "next_cursor": "1837" | null
}
```

**Errors:** `400` if `cursor` is non-numeric. `401` if unauthenticated.

### 4.3 `POST /api/inbox/:id/handle`

Transitions `status` → `handled` for the row at `id`. Last-write-wins; if the row is already `handled` or `dismissed`, the call is a no-op `200`. Internally calls `masterMessagesDb.markHandled(id, 'inbox-ui', null)` — `handled_by` is the literal string `'inbox-ui'` (we do NOT identify the human user inside `master_messages` — multi-user attribution is out of scope for MVP).

**Side effects:**

- `master-messages.ts` emits `message_status_changed` on the S3 bus (existing behaviour).
- The Inbox WS broadcaster (§5) re-snapshots and pushes to all connected clients.

**Response:** `{ ok: true, new_status: 'handled' }` (always `200` if `id` exists, `404` otherwise).

### 4.4 `POST /api/inbox/:id/dismiss`

Same shape as §4.3 but transitions to `dismissed` via `masterMessagesDb.dismissMessage(id, 'inbox-ui', null)`.

### 4.5 `POST /api/inbox/mark-seen`

Sets `users.inbox_last_visited_at = <server-now-ms>` for the authenticated user. Idempotent. Returns `{ ok: true, last_visited_at: <ms> }`.

Called by the frontend:

- When the user opens `/inbox` (page mount).
- When the popover is opened from the sidebar.
- (Optional, debounced 5s) when the popover is currently open and a new triage arrives via WS — so the badge doesn't immediately re-light. **Decision:** _not_ in MVP — keep popover semantics "freeze unread count while open"; the next manual open re-clears.

The server also emits a synthetic WS frame to the _same_ user's other tabs so the badge clears cross-tab. Implementation: the frame is `{ type: 'inbox.unread', unread_count: 0 }` — clients update only their `unread_count` field; the snapshot version is _not_ bumped.

**Cross-tab note:** multiple tabs for the same user share `inbox_last_visited_at`. Tab A marking seen will drop tab B's badge to zero on receipt of the synthetic frame. This is intentional — the badge represents "things since you last looked", and "you" is the user, not the tab.

### 4.6 `InboxItem` shape (shared by §4.1 / §4.2)

```typescript
interface InboxItem {
  id: number; // master_messages.id
  type: string; // 'triage:<action>' verbatim
  recommended_action: string; // parsed from details.recommended_action
  severity_raw: 'low' | 'normal' | 'high'; // details.severity
  severity_effective: 'low' | 'medium' | 'high' | 'critical'; // mapped per 3.1
  priority: string; // master_messages.priority column
  summary: string; // master_messages.summary (rationale[:200])
  rationale: string; // details.rationale (full)
  next_steps: Array<{ step: string; owner: string; urgency: string }>;
  target_session_id: string; // details.target_session_id
  target_session_exists: boolean; // server-side join — see §9.1
  source_signal_id: number; // details.source_signal_id
  batch_size: number; // details.batch_size
  status: 'pending' | 'processing' | 'handled' | 'dismissed';
  handled_by: string | null;
  handled_at: string | null;
  created_at: string; // ISO string (master_messages.created_at)
  created_at_ms: number; // derived: ms since epoch, for client-side sorting/filtering
  is_unread: boolean; // derived from user's inbox_last_visited_at
}
```

Server is the authoritative source for `is_unread`. Client uses the field as-is; it never recomputes from `created_at_ms` alone (would be wrong cross-tab).

### 4.7 Error envelope (consistency with existing CCUI routes)

All errors return `{ error: '<machine code>', message: '<human readable>' }`. Codes used: `unauthorized`, `not_found`, `bad_cursor`, `internal_error`.

---

## 5. WebSocket Protocol

Path: `/ws/inbox`. Auth: same `authenticateWebSocket` flow that `/ws/hub` uses (see `server/index/ws-connection-manager.ts:494-498` for the routing precedent). Routing wired in `ws-connection-manager.ts` `routeWsConnection` switch.

### 5.1 Backend handler

New file `server/index/ws-inbox-handler.ts`, structured identically to `ws-hub-handler.ts`:

```typescript
export function handleInboxConnection(ws: MinimalWs, userId: number): void;
export function broadcastInboxToAll(): void; // re-queries snapshot from DB per user
export function notifyUserMarkedSeen(userId: number): void; // sends 'inbox.unread' frame
export function clientCount(): number;
export function __test_resetClients(): void;
```

Per-user fan-out: `Map<userId, Set<MinimalWs>>`. On connection, the handler immediately sends the initial snapshot (queried per-user so `is_unread` is correct).

### 5.2 Wire frames

```json
// Server → client, on connect and after every status change / new triage:
{ "type": "inbox.snapshot", "snapshot": { /* same shape as §4.1 */ } }

// Server → client, after POST /api/inbox/mark-seen (synthetic, no version bump):
{ "type": "inbox.unread", "unread_count": 0 }
```

Client never sends frames over `/ws/inbox`. All mutations go through REST.

### 5.3 Version semantics & monotonic merge (mirrors `Hub.tsx:50-56`)

```typescript
function mergeSnapshot(prev: InboxSnapshot | null, incoming: InboxSnapshot): InboxSnapshot {
  if (prev === null) return incoming;
  return incoming.version > prev.version ? incoming : prev;
}
```

`version` is generated server-side as a module-level monotonic counter inside `ws-inbox-handler.ts` (NOT persisted; survives only the process lifetime — analogous to S5b's hub version). On process restart, the counter resets to `1` and the next REST/WS snapshot supersedes any stale client state because `prev === null` after page reload.

**REST↔WS race** is handled the same way as Hub (`Hub.tsx:78` REST merge, `Hub.tsx:111` WS merge) — both paths funnel through `mergeSnapshot` and an older snapshot landing after a newer one is dropped silently.

### 5.4 Snapshot generation

A single helper `buildInboxSnapshotForUser(userId)` lives in `server/services/inbox/snapshot.ts`. It runs the active query (§3.4) and the `users` lookup atomically (single SQLite read transaction). All callers (REST `/api/inbox/active`, WS on-connect, WS broadcast) use this one helper.

### 5.5 Broadcast triggers (server-side)

The broadcaster is invoked from:

1. `POST /api/inbox/:id/handle` — after the DB write succeeds.
2. `POST /api/inbox/:id/dismiss` — after the DB write succeeds.
3. A new triage write hook in `server/services/inbox/conductor-hook.ts` — subscribes to the S3 bus with `subscribe({ sources: ['messages'] }, ...)` and re-broadcasts when `payload.type?.startsWith('triage:')`. This is **the only place** S6 reads from the S3 event bus, and it is a passive observer — never writes.
4. `POST /api/inbox/mark-seen` — issues `notifyUserMarkedSeen` (the lightweight `inbox.unread` frame, NOT a full snapshot).

The hook runs after the master_messages write commits and after the S5 conductor writer has finished (the bus is the natural synchronisation point). No risk of double-broadcast on conductor → triage path because `triage:*` writes follow exactly one path.

---

## 6. Component Architecture

### 6.1 File tree (new)

```
src/pages/
  Inbox.tsx                       page entry, tabs, REST first-paint + WS subscription

src/components/inbox/
  InboxSidebarEntry.tsx           sidebar nav link with unread badge
  InboxPopover.tsx                compact 5-item popover triggered from sidebar
  InboxRow.tsx                    accordion row (collapsed = summary; expanded = full)
  InboxRowExpanded.tsx            inner expanded content (rationale, next_steps, breadcrumb, actions)
  InboxEmpty.tsx                  '✓ No active triages — conductor is watching'
  InboxHistoryList.tsx            cursor-paginated infinite scroll for History tab
  InboxToast.tsx                  imperative toast surface (see §8)
  InboxTabs.tsx                   two-tab switcher (Active | History)
  inboxSidebarConfigCache.ts      optional cache for any future config gating (parallel to hubSidebarConfigCache)

src/utils/
  inbox-ws.ts                     WS client (parallel to hub-ws.ts)
  inbox-severity.ts               mapping per §3.1; toast-trigger predicate

src/types/
  inbox.ts                        InboxItem, InboxSnapshot, InboxNotificationFrame

src/__tests__/regressions/
  inbox-merge-snapshot.test.ts
  inbox-severity-mapping.test.ts
  inbox-row-expand.test.tsx
  inbox-toast-trigger.test.tsx
  inbox-popover-navigation.test.tsx
  inbox-empty-state.test.tsx

server/services/inbox/
  snapshot.ts                     buildInboxSnapshotForUser
  conductor-hook.ts               S3 bus subscriber → WS broadcast trigger

server/routes/
  inbox.ts                        REST router (mounted at /api/inbox)

server/index/
  ws-inbox-handler.ts             WS broadcaster

server/__tests__/regressions/
  inbox-rest-active.test.ts
  inbox-rest-history-pagination.test.ts
  inbox-rest-handle-dismiss.test.ts
  inbox-rest-mark-seen.test.ts
  inbox-ws-broadcast.test.ts
  inbox-ws-monotonic-version.test.ts
  inbox-snapshot-builder.test.ts
  inbox-conductor-hook.test.ts
  inbox-migration.test.ts
```

### 6.2 Routing

- `Inbox.tsx` is mounted at `/inbox` in `src/App.tsx` (or wherever `react-router-dom` routes live in this repo). Lazy-loaded with `React.lazy` mirroring `Hub.tsx`'s pattern.
- `InboxSidebarEntry.tsx` is rendered alongside `HubSidebarEntry` in the sidebar (currently `src/components/Sidebar.tsx` or equivalent). The brainstorm-locked decision treats it as a top-level nav entry.

### 6.3 State flow (page mount)

```
mount Inbox.tsx
  ├─ effect A: GET /api/inbox/active                → setSnapshot via mergeSnapshot
  ├─ effect B: connectInboxWs((snap) => setSnap…)   → setSnapshot via mergeSnapshot
  └─ effect C: POST /api/inbox/mark-seen            → server clears unread; WS frame
                                                        echoes 'inbox.unread' to this
                                                        tab and any sibling tabs
```

History tab uses its own infinite-scroll state local to `InboxHistoryList.tsx` — its data does NOT flow through the WS snapshot (status changes that move a row from active to history are visible only on the next History refresh; an explicit "Refresh" link sits at the top of the History tab for power users).

### 6.4 Sidebar/popover state flow

```
mount InboxSidebarEntry.tsx
  ├─ effect: connectInboxWs(...) shared via inbox-ws.ts singleton
  │           - if a connection already exists for this tab, reuse it
  │           - badge re-renders on every snapshot frame
  │           - on 'inbox.unread' frame, set unreadCount=0 without touching snapshot
  └─ click → open InboxPopover.tsx
              ├─ POST /api/inbox/mark-seen (drops the badge for this tab)
              └─ render snapshot.items.slice(0, 5)
                  └─ row click → navigate(`/<session-route>/${item.target_session_id}`)
                                  (skips expand; popover never has an accordion)
```

Single-connection-per-tab is enforced by `inbox-ws.ts` exporting a module-level `getOrCreateInboxConnection(onSnapshot)` that ref-counts subscribers. Closing the page disconnects only when the ref-count drops to zero.

---

## 7. State Machine

Triage row status is owned by `master_messages` (existing column, existing enum). S6 introduces no new states.

```text
                    ┌──────── pending ────────┐
                    │                          │
       (markProcessing — not invoked by S6 UI; reserved
        for any future "I'm investigating" affordance)
                    │                          │
                    ▼                          ▼
                processing                 (dismiss)
                    │                          │
                    ▼                          ▼
                  handled                  dismissed
```

**MVP transitions actually issued by S6:**

- Click "Mark handled" on any row in state ∈ {`pending`, `processing`} → `POST /api/inbox/:id/handle` → state becomes `handled`.
- Click "Dismiss" on any row in state ∈ {`pending`, `processing`} → `POST /api/inbox/:id/dismiss` → state becomes `dismissed`.

Both buttons are hidden (not just disabled) on rows already in a terminal state — those rows live in the History tab and are read-only.

**Read state is OUT of the status enum.** "Unread" is purely a function of `created_at > users.inbox_last_visited_at`. The status machine and the read machine are independent.

**Concurrent-action conflicts:** no optimistic lock. If user A clicks "Mark handled" while user B clicks "Dismiss" on the same row, the second write wins per SQLite write order. Both writes call the existing `markHandled` / `dismissMessage` helpers, which unconditionally UPDATE without checking the prior status. Acceptable for MVP — both terminal states are read-only and the inbox is a personal triage surface, not a coordination tool.

---

## 8. Notification Chrome

### 8.1 Sidebar badge

- Rendered inside `InboxSidebarEntry.tsx` next to the "Inbox" label.
- Shows the integer `snapshot.unread_count` from the latest WS frame.
- Hidden entirely if `unread_count === 0`.
- Capped at `99+` display.
- No animation — the badge appears/disappears immediately on count change. No pulse, no flash.

### 8.2 Toast (severity-aware)

- A new shared imperative API: `showInboxToast(item: InboxItem)`. Lives in `src/components/inbox/InboxToast.tsx`. The component owns a singleton queue with at most 3 visible toasts simultaneously (older ones slide out).
- Trigger condition (in `Inbox.tsx`'s WS handler **and** `InboxSidebarEntry.tsx`'s shared subscription): on any snapshot frame, diff against the previous snapshot. For each new `item.id` not present in `prev.items`, if `severity_effective ∈ {'high', 'critical'}`, call `showInboxToast(item)`.
- Toast content: severity icon (color-coded — `high` orange, `critical` red), `recommended_action` headline, `summary` body.
- Click navigates to `/inbox#item-${id}` (the page scrolls the row into view, auto-expands it, removes the focus ring after 1 frame to avoid sticky styles).
- Auto-dismiss after `4000ms` (within the 3–5s envelope the brainstorm locked).
- **NEVER plays sound.**
- Toast is suppressed entirely if the user is currently on `/inbox` — visiting the page satisfies the "you've been notified" contract.

**Implementation library — decision deferred to Planner.** CCUI ships only a local `CopyToast` (single-purpose, not extensible). Options:

1. Add `sonner` (lightweight, ~10kb, headless).
2. Write a custom `InboxToast` using existing `lucide-react` icons + Tailwind.

The spec mandates the **API surface** (`showInboxToast(item)`, singleton queue, 3-cap, 4s timeout, suppress-when-on-inbox) but leaves the rendering choice to implementation. The Plan must compare bundle cost vs. component reuse and pick one.

### 8.3 Severity → notification routing summary

| `severity_effective` | Sidebar badge increments? | Toast?       | Sound? |
| -------------------- | ------------------------- | ------------ | ------ |
| `low`                | yes                       | no           | never  |
| `medium`             | yes                       | no           | never  |
| `high`               | yes                       | yes (orange) | never  |
| `critical`           | yes                       | yes (red)    | never  |

Suppression on `/inbox`: toasts only. Badge still increments (and gets cleared by `mark-seen` on next interaction).

---

## 9. Edge Cases

### 9.1 Deleted target session

`details.target_session_id` may reference an `app_sessions.app_session_id` that no longer exists (user removed the session, worktree was destroyed, etc.).

- `snapshot.ts` joins against `app_sessions` to compute `target_session_exists` for every active item. Cheap: `WHERE app_session_id IN (?...)`. For the History tab, the same join is done per page.
- `InboxRowExpanded.tsx` reads the field: if `false`, render the "Go to session" button as disabled and show a small `Session removed` inline pill next to the breadcrumb.
- The row is **never hidden** — the historical decision is preserved.

### 9.2 Conductor silence

S6 deliberately exposes no conductor health surface. If the conductor stops writing, the inbox simply stays empty. The brainstorm-locked contract is: if the conductor itself is wedged, **it must write a meta-triage row** (e.g. `triage:investigate` with `target_session_id='__conductor__'`). That row appears in the inbox like any other.

This means S6 does **not** ping `/api/conductor/health` or read `conductor_enabled` from config. The empty state (`InboxEmpty.tsx`) intentionally claims watch is active (`✓ No active triages — conductor is watching`); if the user knows the conductor is disabled, they treat the empty state as no-op. A future v2 may add a small "(conductor disabled)" footnote driven by `GET /api/settings/knowledge`, but it is **out of scope** here.

### 9.3 Two users handle the same row simultaneously

See §7. Last-write-wins, no optimistic check, both writes succeed, the row ends in whichever terminal state was written _last_. The WS broadcast after each write keeps both clients in sync within ~1 WS round-trip. Acceptable trade-off for MVP — coordination across humans is not a real concern for the single-operator use case CCUI targets.

### 9.4 Empty inbox

Active tab with zero items renders `InboxEmpty.tsx`: a centered checkmark icon + the literal string `✓ No active triages — conductor is watching` + a faint secondary line `New triages will appear here.`

### 9.5 REST-vs-WS race

Handled by `mergeSnapshot` (§5.3). The Inbox handler explicitly returns the snapshot's `version` on the REST path, so both paths funnel through the same monotonic merge. Tested by `inbox-ws-monotonic-version.test.ts`.

### 9.6 History pagination — row that transitioned away from active during scroll

If user A is scrolling the History tab and user B handles a `pending` row, the next history page may include the just-handled row (it's now `handled`). This is correct — the row legitimately belongs to history. There is no de-duplication needed because the Active tab and the History tab are _different queries_ against the same column.

Conversely, if a row in History is somehow re-opened to `pending` (not possible via S6 UI — no such button — but possible via direct DB write or future tooling), it will appear in both lists until the History tab is refreshed. Acceptable; documented.

### 9.7 Multi-user content vs. per-user lastSeenAt

Content (`master_messages` rows) and status are global. `lastSeenAt` is per-user (column on `users`). Two users with very different visit patterns will see the same items but different `is_unread` values. The WS broadcaster queries the snapshot per-user precisely so each user gets a correct `is_unread` flag.

### 9.8 Severity vocabulary collision

If a future conductor version starts producing `severity='critical'` or `severity='urgent'` directly, `inbox-severity.ts` falls back to a `severity_effective = 'critical'` mapping so the toast still fires. The mapping table is a single switch with a default of `'medium'` for any unrecognised value. A regression test asserts the default.

---

## 10. Validation Criteria

Each criterion is a numbered, testable contract. The test command and expected outcome are specified.

### Unit / Backend

- **vc-01** — Migration adds `users.inbox_last_visited_at` and is idempotent.
  `npm test -- inbox-migration.test.ts`
  Expect: running `runMigrations()` twice does not throw; second run finds the column and skips the ALTER.

- **vc-02** — `buildInboxSnapshotForUser` returns only rows with `type LIKE 'triage:%'` and `status IN ('pending','processing')` in the `items` array.
  `npm test -- inbox-snapshot-builder.test.ts`
  Expect: a fixture DB with 1 `triage:investigate` (pending), 1 `triage:wait` (handled), 1 `stuck_signal:idle` (pending) returns exactly 1 item.

- **vc-03** — `is_unread` flag is true iff `created_at > users.inbox_last_visited_at`.
  `npm test -- inbox-snapshot-builder.test.ts`
  Expect: with `inbox_last_visited_at = NULL`, all rows report `is_unread=true`; with `inbox_last_visited_at` set to `now-ms`, fresh rows report `is_unread=true`, older rows `false`.

- **vc-04** — `unread_count` matches the count of `is_unread=true` items.
  `npm test -- inbox-snapshot-builder.test.ts`
  Expect: snapshot.unread_count === items.filter(i => i.is_unread).length.

### REST

- **vc-05** — `GET /api/inbox/active` requires auth. Unauthenticated → `401`.
  `npm test -- inbox-rest-active.test.ts`
  Expect: request with no `Authorization` header returns 401 with `{ error: 'unauthorized' }`.

- **vc-06** — `GET /api/inbox/history?cursor=&limit=` paginates correctly.
  `npm test -- inbox-rest-history-pagination.test.ts`
  Expect: with 73 fixture rows, first page (no cursor, limit=50) returns 50 items + next_cursor; second page (cursor=<last id>, limit=50) returns 23 items + next_cursor=null.

- **vc-07** — `POST /api/inbox/:id/handle` updates status to `handled` and is idempotent.
  `npm test -- inbox-rest-handle-dismiss.test.ts`
  Expect: first call → status=`handled`, response `{ ok:true, new_status:'handled' }`; second call → still `handled`, response `{ ok:true, new_status:'handled' }`.

- **vc-08** — `POST /api/inbox/:id/dismiss` symmetric to vc-07.
  `npm test -- inbox-rest-handle-dismiss.test.ts`

- **vc-09** — `POST /api/inbox/mark-seen` updates `users.inbox_last_visited_at` to a value within 5s of server now.
  `npm test -- inbox-rest-mark-seen.test.ts`
  Expect: after call, `SELECT inbox_last_visited_at FROM users WHERE id=?` returns a value `t` such that `|t - Date.now()| < 5000`.

### WebSocket

- **vc-10** — A new triage write triggers a `/ws/inbox` broadcast with snapshot containing the new row.
  `npm test -- inbox-ws-broadcast.test.ts`
  Expect: connect a fake WS client, write a `triage:investigate` row via `masterMessagesDb.createMessage`, await frame, assert `frame.type === 'inbox.snapshot'` and `frame.snapshot.items.find(i => i.id === newId)` is truthy.

- **vc-11** — A status change (handle/dismiss) triggers a `/ws/inbox` broadcast with the row absent (because it left the active set).
  `npm test -- inbox-ws-broadcast.test.ts`
  Expect: similar to vc-10 but call `POST /api/inbox/:id/handle` and assert the broadcast snapshot does NOT contain the handled item.

- **vc-12** — `mergeSnapshot` drops older versions.
  `npm test -- inbox-ws-monotonic-version.test.ts`
  Expect: `mergeSnapshot({ version: 5, ... }, { version: 4, ... })` returns the v5 snapshot unchanged.

- **vc-13** — `notifyUserMarkedSeen` emits an `inbox.unread` frame (not a full snapshot) to all sockets owned by that user.
  `npm test -- inbox-ws-broadcast.test.ts`
  Expect: 2 WS clients for the same user. POST mark-seen. Both receive `{ type: 'inbox.unread', unread_count: 0 }`; neither receives `inbox.snapshot` (a separate snapshot push may follow only if also triggered by a write).

### Conductor hook

- **vc-14** — The conductor-hook subscriber filters bus rows: only `payload.type?.startsWith('triage:')` triggers a broadcast.
  `npm test -- inbox-conductor-hook.test.ts`
  Expect: synthetic bus rows with `payload.type='stuck_signal:idle'`, `payload.type='triage:wait'`, and missing `payload.type` are dispatched to the hook; only the `triage:wait` row invokes `broadcastInboxToAll`.

### Frontend unit

- **vc-15** — Severity mapping table is exhaustive and `'normal' → 'medium'`.
  `npm test -- inbox-severity-mapping.test.ts`
  Expect: a parametrised test covers all 4 input values and an unknown value (default `'medium'`).

- **vc-16** — Toast trigger predicate fires only for `severity_effective ∈ {'high', 'critical'}`.
  `npm test -- inbox-toast-trigger.test.tsx`
  Expect: dispatch 4 fake snapshot frames (one per severity); `showInboxToast` is called exactly twice (for high + critical).

- **vc-17** — `InboxRow` expands on click and shows full rationale + next_steps.
  `npm test -- inbox-row-expand.test.tsx`
  Expect: render with a 2-step item; before click, only summary visible; after click, both `step` strings visible; after second click, collapsed again.

- **vc-18** — Empty state renders the literal copy.
  `npm test -- inbox-empty-state.test.tsx`
  Expect: `getByText('✓ No active triages — conductor is watching')` resolves.

### E2E (frontend, agent-browser)

- **vc-19** — Badge increments on new triage arrival via WS.
  Scenario: launch CCUI in browser, log in as `test/test1234`. Open a second tab. Insert a `triage:investigate` row via a backend test endpoint or direct DB write. Assert: within 2s, both tabs show `1` on the sidebar Inbox badge.
  Test file: `nl-tests/inbox-badge.spec.md`.

- **vc-20** — Accordion expand displays `next_steps`.
  Scenario: navigate to `/inbox`, click the first row, assert the next_steps list is visible and contains the fixture text. Click again, assert collapsed.
  Test file: `nl-tests/inbox-accordion.spec.md`.

- **vc-21** — High-severity triage fires a toast; low-severity does not.
  Scenario: navigate to a non-inbox route (e.g. `/`). Insert a `severity=high` triage, assert a toast becomes visible top-right. Dismiss. Insert a `severity=low` triage, assert no toast appears within 5s. (Sidebar badge increments in both cases.)
  Test file: `nl-tests/inbox-toast-severity.spec.md`.

### Build / quality

- **vc-22** — `npm run check` passes (typecheck + lint + format).
  Expect: zero errors. Any new files comply with the structured-logger requirement (`createLogger(import.meta.url)` or `createLogger('ModuleName')`).

---

## 11. Architectural Budget

Mirrors S5 spec §14. Hard cap before requiring spec amendment:

| Surface                                   | Files                 | Net new LOC    | Notes                                                     |
| ----------------------------------------- | --------------------- | -------------- | --------------------------------------------------------- |
| `server/routes/inbox.ts`                  | 1                     | ≤ 180          | 5 routes + auth wiring                                    |
| `server/services/inbox/snapshot.ts`       | 1                     | ≤ 120          | Single query + per-user join + severity mapping helper    |
| `server/services/inbox/conductor-hook.ts` | 1                     | ≤ 60           | Bus subscriber + broadcaster call                         |
| `server/index/ws-inbox-handler.ts`        | 1                     | ≤ 100          | Mirrors `ws-hub-handler.ts`                               |
| `server/index/ws-connection-manager.ts`   | +1 case in switch     | ≤ 10           | Add `/ws/inbox` route                                     |
| `server/index/api-routes.ts`              | +1 line               | 1              | `app.use('/api/inbox', authenticateToken, inboxRouter)`   |
| `server/database/connection.ts` migration | +1 block              | ≤ 20           | Add `users.inbox_last_visited_at`                         |
| Backend tests                             | 9 files               | ≤ 900 total    | One per regression area                                   |
| `src/pages/Inbox.tsx`                     | 1                     | ≤ 160          | REST + WS + tabs + mark-seen                              |
| `src/components/inbox/*`                  | 9 files               | ≤ 700 total    | Layout-heavy but each component small                     |
| `src/utils/inbox-ws.ts`                   | 1                     | ≤ 80           | Mirrors `hub-ws.ts`                                       |
| `src/utils/inbox-severity.ts`             | 1                     | ≤ 40           | Pure mapping + predicate                                  |
| `src/types/inbox.ts`                      | 1                     | ≤ 60           | Types only                                                |
| Frontend tests                            | 6 files               | ≤ 500 total    |                                                           |
| Sidebar wiring                            | +1 import + render    | ≤ 10           | Add `<InboxSidebarEntry />` next to `<HubSidebarEntry />` |
| NL E2E specs                              | 3 files               | ≤ 150 total    | Markdown specs for agent-browser                          |
| **Total**                                 | **~26 net new files** | **≤ 3090 LOC** |                                                           |

**Flag if exceeded:** if `Inbox.tsx` is heading past 200 LOC during implementation, lift snapshot-merge / WS-connect / mark-seen plumbing into custom hooks (`useInboxSnapshot`, `useInboxNotifications`) rather than inline. Update the spec rather than silently overrunning.

---

## 12. Test Plan

### 12.1 Backend regression tests

| File                                    | Targets                                                  |
| --------------------------------------- | -------------------------------------------------------- |
| `inbox-migration.test.ts`               | vc-01                                                    |
| `inbox-snapshot-builder.test.ts`        | vc-02, vc-03, vc-04                                      |
| `inbox-rest-active.test.ts`             | vc-05, snapshot.version increments across mutations      |
| `inbox-rest-history-pagination.test.ts` | vc-06, bad cursor → 400                                  |
| `inbox-rest-handle-dismiss.test.ts`     | vc-07, vc-08, terminal-state idempotency                 |
| `inbox-rest-mark-seen.test.ts`          | vc-09, cross-tab notify dispatch                         |
| `inbox-ws-broadcast.test.ts`            | vc-10, vc-11, vc-13                                      |
| `inbox-ws-monotonic-version.test.ts`    | vc-12                                                    |
| `inbox-conductor-hook.test.ts`          | vc-14, hook does NOT broadcast for `stuck_signal:*` rows |

All backend tests run under `node --experimental-vm-modules` and use the existing in-memory SQLite test harness (matches `hub-rest.test.ts` and `conductor-*.test.ts` patterns).

### 12.2 Frontend regression tests

| File                                | Targets                                               |
| ----------------------------------- | ----------------------------------------------------- |
| `inbox-merge-snapshot.test.ts`      | vc-12 (mirror)                                        |
| `inbox-severity-mapping.test.ts`    | vc-15                                                 |
| `inbox-row-expand.test.tsx`         | vc-17                                                 |
| `inbox-toast-trigger.test.tsx`      | vc-16                                                 |
| `inbox-popover-navigation.test.tsx` | popover renders top 5, click navigates, never expands |
| `inbox-empty-state.test.tsx`        | vc-18                                                 |

### 12.3 NL E2E (agent-browser)

| File                                    | Targets |
| --------------------------------------- | ------- |
| `nl-tests/inbox-badge.spec.md`          | vc-19   |
| `nl-tests/inbox-accordion.spec.md`      | vc-20   |
| `nl-tests/inbox-toast-severity.spec.md` | vc-21   |

E2E tests follow the project's `nl-tests/README.md` conventions and use `--session s6-triage-inbox-<intent>` for every command, closing the session at end.

### 12.4 Acceptance flow

1. Run `npm run check` → must pass (vc-22).
2. Run `npm test -- inbox-` → all 15 backend + frontend test files pass.
3. Run the 3 NL E2E specs via agent-browser → all pass against a dev server seeded with fixture triage rows.

---

## 13. Migration / Rollback

### 13.1 Forward migration

Single ALTER inside `runMigrations()` in `server/database/connection.ts`, sandwiched among the existing user-table migrations (e.g. after the DingTalk Stream migration around line 762):

```typescript
{
  const userColsInbox = db.pragma('table_info(users)') as ColumnInfo[];
  const userColNamesInbox = userColsInbox.map((col) => col.name);
  if (!userColNamesInbox.includes('inbox_last_visited_at')) {
    log.info('Running migration: Adding inbox_last_visited_at column to users');
    db.exec(`ALTER TABLE users ADD COLUMN inbox_last_visited_at INTEGER DEFAULT NULL`);
  }
}
```

Idempotent by inspecting `PRAGMA table_info`. No schema_version bump required (additive column, follows the codebase pattern for the other 15+ inline `users` migrations).

### 13.2 Rollback

If S6 must be ripped out:

1. Remove all files listed in §6.1 (purely additive — no existing code is rewritten).
2. Remove the `<InboxSidebarEntry />` JSX from the sidebar.
3. Remove `app.use('/api/inbox', ...)` from `api-routes.ts`.
4. Remove the `/ws/inbox` case from `ws-connection-manager.ts`.
5. Optionally drop the column: `ALTER TABLE users DROP COLUMN inbox_last_visited_at;` (SQLite ≥ 3.35 supports DROP COLUMN). The column is safe to leave in place — nothing else reads it.
6. **Do NOT touch `master_messages`.** Triage rows remain and continue to be readable by future surfaces.

No data loss. No conductor disturbance — S5 keeps writing.

---

## 14. Trial-Phase Concerns

Items to watch when S6 first lands behind a feature flag (the flag itself is OUT of scope — gating logic is one line in `InboxSidebarEntry.tsx` if needed).

| Concern                         | Symptom                                                                 | Mitigation                                                                                                                                                                   |
| ------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Toast fatigue                   | Users complain about too many toasts                                    | Severity threshold is the lever — change toast condition to `severity_effective === 'critical'` only. One line in `inbox-severity.ts`.                                       |
| `lastSeenAt` desync across tabs | User clears unread in tab A, tab B still shows the badge for >5s        | Verify the `inbox.unread` synthetic frame actually fans out across the user's socket set. Add jitter logging to `notifyUserMarkedSeen`.                                      |
| WS reconnect storms             | High client count → many full snapshot pushes                           | Currently each connect pulls a per-user snapshot. If load is observed, debounce broadcast triggers (coalesce within 200ms). NOT in MVP.                                      |
| Conductor silently disabled     | Empty state forever, no breadcrumb why                                  | Decision is intentional (§9.2). If users find it confusing within first week, add a `(conductor disabled)` footnote driven by `GET /api/settings/knowledge`.                 |
| History tab pagination drift    | New writes during scroll appear to push old items into and out of pages | Cursor is `id`-based and monotonically decreasing, so DESCENDING by id never duplicates rows across pages even with inserts. Confirmed by vc-06.                             |
| Severity vocabulary drift       | A new conductor version emits `severity='warning'` etc.                 | The mapping default of `'medium'` makes this safe — no crash, just no toast. Add the new value to the explicit table when observed.                                          |
| Multi-user attribution opacity  | Two operators can't tell who handled a row                              | `handled_by='inbox-ui'` is a known limitation. If operators ask for it, add per-user attribution by threading the authenticated user id into `handled_by` (one-line change). |

---

## 15. Decisions Log

This section enumerates every decision locked during the 2026-06-05 brainstorm, mirroring S5 spec §18.

1. **Worktree origin.** S6 derives from the `conductor-hub-s5b` tip (the worktree was created before this spec was authored). S5b's Hub patterns are the load-bearing reference implementation; spec sections cite specific files and line numbers from S5b.

2. **`next_steps` display.** Read-only list, no per-step action buttons. Rationale: the conductor's `next_steps` are suggestions for the _triage operator_, not invokable commands. Adding buttons would imply machine-actionable semantics the conductor never promises.

3. **Entry form.** Hybrid: sidebar badge → popover with latest 5 + "View all" link → standalone `/inbox` page. Rationale: the popover catches the impulsive "what's new" glance; the page hosts the heavier accordion + history workflow.

4. **Status model.** Per-user `lastSeenAt` (read tracking) + retain existing `pending | processing | handled | dismissed` enum. Status changes ONLY via explicit "Mark handled" / "Dismiss" buttons. Rationale: separating "read" from "actioned" matches how operators actually use the surface — many triages get glanced at but require no action.

5. **Default view on `/inbox`.** Active only (`pending` + `processing`); top tab toggles to "All history" (`handled` + `dismissed`). Never auto-purge rows. Rationale: the conductor produces ≤ 20 triage rows per hour upstream, so an unbounded active list is fine; history is searchable evidence the operator can scroll later.

6. **Card UX.** Accordion — row click expands inline (rationale + next_steps + breadcrumb + actions). "Go to session" is the secondary button (top-right of expanded card). Rationale: most triages can be resolved without navigating away (just mark handled); expanding lets the operator decide before committing to a context switch.

7. **Popover.** Always compact — row click directly navigates to `target_session_id`. No inline expand inside the popover. "View all" opens `/inbox`. Rationale: the popover is for fast triage, not detail review.

8. **Notification arrival severity-aware.** `low`/`medium` → silent badge increment only; `high`/`critical` → also fire toast (top-right, auto-dismiss 3–5s, click navigates). NEVER play sound. Rationale: the user said audio is intrusive in a multi-window dev environment; visual escalation is sufficient.

9. **Source signal exposure.** Text breadcrumb only: `Source: sig_<id> (batch of N)`. Non-clickable in the expanded card footer. S6 does NOT query `signal_bus`. Rationale: a full signal inspector is its own future surface; S6's job is triage, not provenance debugging.

10. **Badge formula.** `count(status IN ('pending','processing') AND createdAt > user.inbox_last_visited_at)`. Rationale: matches "unread among actionable", excluding noise from the history tab.

11. **WS push pattern.** Mirror S5b — backend pushes small full snapshot on every triage write, frontend uses monotonic-version `mergeSnapshot`. Rationale: same race semantics already proven in S5b; no need to invent diff/patch protocol for ≤ 20 rows.

12. **REST namespace.** NEW `/api/inbox/*`, auth-gated via the standard `authenticateToken` middleware. Internally queries `master_messages WHERE type LIKE 'triage:%'`. Rationale: the existing `/master/messages/*` route is `localhostOnly` and not designed for human-user authentication; a clean new namespace avoids surprising the operator with unrelated message types.

13. **Pagination strategy.** Active tab: no pagination (volume-capped upstream). History tab: cursor-based, 50/page, infinite scroll. Rationale: the active tab needs to render the whole picture (operator scans top-to-bottom); history needs unbounded scrollback but can stream.

14. **Multi-user split.** Content + status are global. `lastSeenAt` is per-user. Rationale: a triage is an objective fact about a session — multiple operators should see the same row in the same state. Read-tracking is personal.

15. **`lastSeenAt` schema.** New column `users.inbox_last_visited_at INTEGER` (unix-ms). Rationale: matches the unix-ms convention used by other recent column additions (`session_tasks`, `events`); avoids the DATETIME timezone trap.

16. **Bulk actions.** None in MVP. Rationale: low volume + the cost of building selection state isn't justified; can be added without schema change later.

17. **Filters/sort.** Sort by `createdAt DESC`. No severity / source-session filters in MVP. Rationale: same as 16 — additive later if needed.

18. **Deleted `target_session_id`.** Show card + disabled "Go to session" button + "Session removed" inline badge. Do NOT hide. Rationale: hiding rewrites history; the triage was real even if the session it referenced is gone.

19. **Empty state.** Literal copy: `✓ No active triages — conductor is watching`. Rationale: ambient affirmation that the system is alive, even when there's nothing to surface.

20. **Conductor health indicator.** OUT of scope. The conductor must write a meta-triage if it's struggling. Rationale: avoids building two parallel observability surfaces; keeps the inbox surface single-purpose.

21. **Concurrent action conflicts.** No optimistic lock; last-write-wins. Rationale: single-operator-dominant use case + cost of contention UI is not justified.

22. **Toast component choice.** Deferred to Planner. Spec defines the API surface (`showInboxToast(item)`, singleton queue, 3-cap, 4s auto-dismiss, suppression while on `/inbox`); implementation picks `sonner` vs custom. Rationale: bundle-size vs. component-reuse trade-off is best evaluated when implementation begins.

23. **Severity vocabulary reconciliation.** Conductor's `{low, normal, high}` + the unused `urgent` from `master_messages.priority` map to S6's `{low, medium, high, critical}` via a single-source `inbox-severity.ts` table. Rationale: keeps brainstorm-named notification levels intact without forcing the conductor to change its enum.

24. **`handled_by` value from S6.** Literal string `'inbox-ui'`. Rationale: deferring multi-user attribution; consistent fixed value is easy to filter on later.

25. **WS broadcast trigger source.** Subscribe to S3 bus (`source='messages'`, `payload.type startsWith 'triage:'`) rather than wrapping the writer. Rationale: keeps S5's writer untouched; the bus is the natural fan-out point.

---

## 16. Open Questions / Deferred

Explicitly out of MVP. Each is recoverable later without schema change unless noted.

1. **Toast library choice (sonner vs custom).** Deferred to Planner (decision §22).
2. **Per-user attribution of `handled_by`.** Currently `'inbox-ui'`. Adding the real user id is a one-liner but raises the question of whether to show "handled by Alice" in the History tab. Not in MVP.
3. **Triage edit / annotation.** No way to add a note when marking handled. `master_messages.response` is left NULL. Future: a textarea on Mark Handled.
4. **Bulk select + bulk handle/dismiss.** Out per decision §16.
5. **Severity filter, source-session filter, full-text search.** Out per decision §17.
6. **Conductor health surface.** Out per decision §20.
7. **Signal inspector / drill-into-bus.** Out per decision §9.
8. **Re-open a handled/dismissed row.** No "undo" button. Database write would be straightforward; UX of the affordance is the deferred half.
9. **Snooze a triage.** Hub has snooze; Inbox does not. Triages don't have the same "task" semantics — they're events the operator either addresses or dismisses. Snooze deferred.
10. **Cross-tab popover sync after `mark-seen`.** Spec keeps popover content frozen while open and re-clears unread only on the next manual open. Auto-refresh of the open popover content on WS push is left out — would require additional UX thinking (jumpy lists vs. stale view).
11. **Inbox feature flag.** No explicit `inbox.enabled` config in MVP. If trial reveals the need to dark-launch, add a single config read mirroring `conductor_hub.enabled` in `hubSidebarConfigCache`.
12. **REST-snapshot caching.** Per-user snapshot is rebuilt on every WS broadcast (up to ~one per second under heavy conductor activity). If profiling shows a bottleneck, add a per-user 250ms debounce. Not premature today.
13. **`conductor` writes that target `app_session_id='__conductor__'`.** §9.2 anticipates meta-triages. S6 renders them like any other row with `target_session_exists=false` and a special breadcrumb tag (`Source: conductor self`). Spec captures the contract; the special-case tag is a Phase-2 polish item.

---

## 17. Acceptance Criteria (rollup)

S6 is shippable when:

1. All 22 `vc-*` validation criteria pass (§10).
2. `npm run check` is clean.
3. The dev server boots without warnings (migration runs idempotently across two start cycles).
4. A manual smoke run against a seeded dev server confirms:
   - Sidebar shows Inbox link with badge after inserting one `triage:high` row.
   - Clicking the badge opens the popover with the row.
   - Clicking "View all" navigates to `/inbox`.
   - The page shows the row in Active; clicking the row expands the accordion with rationale + 2 next_steps.
   - Clicking "Mark handled" removes the row from Active and adds it to History (after manual switch).
   - Inserting a second `triage:critical` row while _not_ on `/inbox` fires a red toast top-right.
   - Inserting a third `triage:critical` row while currently on `/inbox` does NOT fire a toast (suppression per §8.2).

---
