# DingTalk Stream Per-Event Subscription — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users independently toggle the four DingTalk Stream notification sub-channels (session_completed markdown, session_error markdown, permission_request markdown twin, permission_request interactive card) via a new `users.dingtalk_stream_events` JSON column, replacing the current hardcoded "always send card, never send markdown for permissions" behaviour.

**Architecture:** One new TEXT column on `users` (`dingtalk_stream_events`) holding a JSON object with four booleans. Defaults preserve existing behaviour for un-migrated rows. Backend gating moves from a hardcoded `event.type !== 'permission_request'` check in `trySendEvent` to per-event boolean lookups; card send in `notifyPermissionRequest` is gated separately. Frontend mirrors the existing webhook events panel pattern.

**Tech Stack:** SQLite via better-sqlite3, Node + Express (TS), React 18 + Vite + TailwindCSS, Jest with `jest.unstable_mockModule` for ESM module mocking.

**Spec:** `docs/superpowers/specs/2026-06-05-dingtalk-stream-events-design.md`

---

## File Map

**New files:**

- `server/__tests__/regressions/dingtalk-stream-events-filtering.test.ts` — regression lock

**Modified files:**

- `server/database/connection.ts` (~line 742-762) — migration: add `dingtalk_stream_events` column
- `server/database/users.ts` (~line 42-53, 187-256) — `DingTalkConfig` field, SELECT lists, `updateDingTalkStreamConfig` signature
- `server/notifications/events.ts` (~line 34, 105-203, 285-322) — new `DingTalkStreamEvents` type, `resolveStreamConfig` returns events, `trySendEvent` per-event gating, `notifyPermissionRequest` card gating
- `server/routes/settings.ts` (~line 460-528) — GET/POST `/dingtalk/stream` carry the `events` field
- `src/features/settings/components/DingTalkSettings.tsx` (~line 23-29, 51-95, 183-214, 460-568) — `streamEvents` state, toggle handler, 4 toggles + combination note, save flow
- `server/__tests__/notifications/events.test.ts` — **new** file (does not exist yet) for the matrix of behavioural cases

---

## Phase 1 — Database column

### Task 1: Migration for `dingtalk_stream_events`

**Files:**

- Modify: `server/database/connection.ts:742-762`

- [ ] **Step 1: Add the migration**

In the migration block that starts at line 742 (`// Migration: Add DingTalk Stream columns to users table`), append a new column-existence guard after the existing `dingtalk_conversation_id` guard (currently ending around line 761). Insert before the closing `}` of that block:

```ts
if (!userColNames3.includes('dingtalk_stream_events')) {
  log.info('Running migration: Adding DingTalk Stream events column');
  db.exec(
    `ALTER TABLE users ADD COLUMN dingtalk_stream_events TEXT DEFAULT '{"session_completed":true,"session_error":true,"permission_request":false,"permission_card":true}';`
  );
}
```

Note: `userColNames3` was captured at the top of the block (line 745) and is still in scope. Do NOT re-pragma `table_info` — reuse the existing list.

- [ ] **Step 2: Run the typecheck and start the dev server to verify migration**

Run: `npm run check`
Expected: PASS (no type errors)

Then: `npm run dev:status` and (if running) `npm run dev:stop && npm run dev:start`
Expected: server starts cleanly; the new log line `Running migration: Adding DingTalk Stream events column` appears once on first start, never again.

If the dev server is already running, do NOT skip the restart — the migration runs at startup only.

- [ ] **Step 3: Verify the column exists**

Run:

```bash
sqlite3 server/database/auth.db "PRAGMA table_info(users);" | grep dingtalk_stream_events
```

Expected output (one line):

```
<n>|dingtalk_stream_events|TEXT|0|'{"session_completed":true,"session_error":true,"permission_request":false,"permission_card":true}'|0
```

If the line is missing, the migration block scoping is wrong — re-check that the `if (!userColNames3.includes(...))` guard is inside the same `{ ... }` block that declared `userColNames3`.

- [ ] **Step 4: Commit**

```bash
git add server/database/connection.ts
git commit -m "feat(db): add dingtalk_stream_events column with backward-compat default"
```

---

### Task 2: Extend `DingTalkConfig` + DB accessors for the new column

**Files:**

- Modify: `server/database/users.ts:42-53` (interface)
- Modify: `server/database/users.ts:187-194` (`getDingTalkConfig`)
- Modify: `server/database/users.ts:208-215` (`getFirstDingTalkConfig`)
- Modify: `server/database/users.ts:221-228` (`getDingTalkStreamConfig`)
- Modify: `server/database/users.ts:230-240` (`updateDingTalkStreamConfig`)
- Modify: `server/database/users.ts:249-256` (`getFirstDingTalkStreamConfig`)

- [ ] **Step 1: Add the field to `DingTalkConfig`**

Edit `DingTalkConfig` (line 42-53). Insert this new field **immediately after** `dingtalk_conversation_id?: string | null;`:

```ts
  dingtalk_stream_events?: string | null;
```

- [ ] **Step 2: Add the column to the four SELECTs**

For each of these four functions, add `dingtalk_stream_events` to the SELECT list — append it at the end of the existing columns to minimise diff churn:

1. `getDingTalkConfig` (line 187-194): SELECT becomes
   ```
   SELECT dingtalk_webhook_url, dingtalk_secret, dingtalk_events, dingtalk_enabled, dingtalk_app_key, dingtalk_app_secret, dingtalk_stream_enabled, dingtalk_card_template_id, dingtalk_stream_events FROM users WHERE id = ?
   ```
2. `getFirstDingTalkConfig` (line 208-215): same column added after `dingtalk_card_template_id`.
3. `getDingTalkStreamConfig` (line 221-228): SELECT becomes
   ```
   SELECT dingtalk_app_key, dingtalk_app_secret, dingtalk_stream_enabled, dingtalk_card_template_id, dingtalk_conversation_id, dingtalk_stream_events FROM users WHERE id = ?
   ```
4. `getFirstDingTalkStreamConfig` (line 249-256): same as `getDingTalkStreamConfig` plus the leading `id,`.

- [ ] **Step 3: Extend `updateDingTalkStreamConfig` to accept events JSON**

Replace the whole function body at line 230-240 with:

```ts
  updateDingTalkStreamConfig: (
    userId: number,
    appKey: string | null,
    appSecret: string | null,
    cardTemplateId?: string | null,
    eventsJson?: string | null
  ): void => {
    if (eventsJson === undefined) {
      // Preserve existing events JSON
      const stmt = db.prepare(
        'UPDATE users SET dingtalk_app_key = ?, dingtalk_app_secret = ?, dingtalk_card_template_id = ? WHERE id = ?'
      );
      stmt.run(appKey, appSecret, cardTemplateId ?? null, userId);
    } else {
      const stmt = db.prepare(
        'UPDATE users SET dingtalk_app_key = ?, dingtalk_app_secret = ?, dingtalk_card_template_id = ?, dingtalk_stream_events = ? WHERE id = ?'
      );
      stmt.run(appKey, appSecret, cardTemplateId ?? null, eventsJson, userId);
    }
  },
```

Rationale: `undefined` means "caller did not touch the events field" (preserve existing); explicit `null` means "reset to NULL" (will fall back to column default on next read).

- [ ] **Step 4: Typecheck**

Run: `npm run check`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/database/users.ts
git commit -m "feat(db): expose dingtalk_stream_events in DingTalkConfig + accessors"
```

---

## Phase 2 — Notification engine

### Task 3: `DingTalkStreamEvents` type + `resolveStreamConfig` returns events

**Files:**

- Modify: `server/notifications/events.ts:27-42` (type block)
- Modify: `server/notifications/events.ts:134-146` (`resolveStreamConfig`)

- [ ] **Step 1: Add the new interface**

Find the existing `interface DingTalkEvents` (around line 34) and add this interface **immediately after** it:

```ts
interface DingTalkStreamEvents {
  session_completed: boolean;
  session_error: boolean;
  permission_request: boolean;
  permission_card: boolean;
}

const DEFAULT_STREAM_EVENTS: DingTalkStreamEvents = {
  session_completed: true,
  session_error: true,
  permission_request: false,
  permission_card: true,
};
```

(`DEFAULT_STREAM_EVENTS` is colocated here so the default is defined exactly once in the codebase.)

- [ ] **Step 2: Change `resolveStreamConfig` to return events**

Replace the whole function (line 134-146) with:

```ts
/**
 * Resolve the first user's DingTalk Stream config.
 * Returns null if Stream is not configured or not enabled.
 */
function resolveStreamConfig(): {
  appKey: string;
  appSecret: string;
  events: DingTalkStreamEvents;
} | null {
  const config = userDb.getFirstDingTalkStreamConfig();
  if (!config?.dingtalk_app_key || !config?.dingtalk_app_secret) return null;
  if (!config.dingtalk_stream_enabled) return null;

  let events: DingTalkStreamEvents = { ...DEFAULT_STREAM_EVENTS };
  if (config.dingtalk_stream_events) {
    try {
      const parsed = JSON.parse(config.dingtalk_stream_events) as Partial<DingTalkStreamEvents>;
      events = { ...DEFAULT_STREAM_EVENTS, ...parsed };
    } catch {
      // Use defaults on malformed JSON
    }
  }

  return {
    appKey: config.dingtalk_app_key,
    appSecret: config.dingtalk_app_secret,
    events,
  };
}
```

The `{...DEFAULT, ...parsed}` merge ensures a missing key (e.g. a future 5th event) falls back to the default instead of being `undefined`.

- [ ] **Step 3: Typecheck**

Run: `npm run check`
Expected: PASS (the `trySendEvent` call site at line 199 still compiles — `streamConfig.events` is unused there for now).

- [ ] **Step 4: Commit**

```bash
git add server/notifications/events.ts
git commit -m "refactor(notifications): resolveStreamConfig returns DingTalkStreamEvents"
```

---

### Task 4: Replace the hardcoded stream gate in `trySendEvent`

**Files:**

- Modify: `server/notifications/events.ts:160-203` (`trySendEvent`)

- [ ] **Step 1: Replace the early-return guard (line 164-167)**

Currently:

```ts
const ntfyActive = ntfyConfig && ntfyConfig.events[event.type];
const webhookActive = dingTalkConfig && dingTalkConfig.events[event.type];
if (!ntfyActive && !webhookActive && !streamConfig) return;
```

Replace with:

```ts
const ntfyActive = ntfyConfig && ntfyConfig.events[event.type];
const webhookActive = dingTalkConfig && dingTalkConfig.events[event.type];
const streamMarkdownActive =
  streamConfig &&
  ((event.type === 'session_completed' && streamConfig.events.session_completed) ||
    (event.type === 'session_error' && streamConfig.events.session_error) ||
    (event.type === 'permission_request' && streamConfig.events.permission_request));
if (!ntfyActive && !webhookActive && !streamMarkdownActive) return;
```

This preserves the original "no active channel → skip dedup mark" optimisation but extends it to the per-event stream gate.

- [ ] **Step 2: Replace the hardcoded send guard (line 198-202)**

Currently:

```ts
// Stream robot (markdown via OpenAPI) — skip permission_request since it gets an interactive card instead
if (streamConfig && event.type !== 'permission_request') {
  const formatted = formatDingTalk(event);
  sendDingTalkStreamMarkdown(formatted.title, formatted.text).catch(() => {});
}
```

Replace with:

```ts
// Stream robot (markdown via OpenAPI) — per-event subscription
if (streamMarkdownActive) {
  const formatted = formatDingTalk(event);
  sendDingTalkStreamMarkdown(formatted.title, formatted.text).catch(() => {});
}
```

(`streamMarkdownActive` is already in scope from Step 1.)

- [ ] **Step 3: Typecheck**

Run: `npm run check`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add server/notifications/events.ts
git commit -m "feat(notifications): gate stream markdown sends on per-event toggles"
```

---

### Task 5: Gate `notifyPermissionRequest` card on `permission_card`

**Files:**

- Modify: `server/notifications/events.ts:285-322` (`notifyPermissionRequest`)

- [ ] **Step 1: Read the current function**

The card-send block is around line 306-320. The current code unconditionally calls `sendDingTalkCard` whenever `requestId` is set and `toolName !== 'AskUserQuestion'`. Confirm the exact pre-edit shape by reading the function once before editing.

- [ ] **Step 2: Add the gate**

Find the line that calls `sendDingTalkCard(...)` (currently around line 308-318). Wrap that single call in a config check. The block already calls `trySendEvent` above it (which uses its own `resolveStreamConfig`). Get a fresh resolved config for the card check (cheap — one DB read):

Before the `sendDingTalkCard` call, insert:

```ts
    const streamConfig = resolveStreamConfig();
    if (streamConfig && streamConfig.events.permission_card) {
```

Close the `if` after the `.catch(...)` of `sendDingTalkCard`. (The exact closing-brace placement: just before the next statement in the function, or before the function's closing `}` if `sendDingTalkCard` is the last statement.)

If `sendDingTalkCard` is already inside an `if (requestId && toolName !== 'AskUserQuestion')` block, nest the new `if` inside that — do NOT replace the outer guard.

- [ ] **Step 3: Typecheck**

Run: `npm run check`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add server/notifications/events.ts
git commit -m "feat(notifications): gate stream permission card on per-event toggle"
```

---

## Phase 3 — HTTP layer

### Task 6: GET/POST `/dingtalk/stream` carry `events`

**Files:**

- Modify: `server/routes/settings.ts:460-528`

- [ ] **Step 1: Update the GET handler (line 464-486)**

The current response shape is:

```ts
res.json({
  app_key: config?.dingtalk_app_key || '',
  has_app_secret: !!config?.dingtalk_app_secret,
  stream_enabled: !!config?.dingtalk_stream_enabled,
  connected: isStreamConnected(),
  card_template_id: config?.dingtalk_card_template_id || '',
  runtime: { ... },
});
```

Add an `events` field. Because we need the same default-merge logic as the backend, **import** the resolver/defaults from `events.ts`. But the cleanest fit here is to inline a small parser to avoid exporting `DEFAULT_STREAM_EVENTS` from events.ts (which would pollute its public surface):

Add at the top of `settings.ts` (next to the other type imports — find an existing `type ... from '@server/...'` import):

```ts
// Inline default; mirrors DEFAULT_STREAM_EVENTS in @server/notifications/events.
const STREAM_EVENTS_DEFAULT = {
  session_completed: true,
  session_error: true,
  permission_request: false,
  permission_card: true,
};
type StreamEventsShape = typeof STREAM_EVENTS_DEFAULT;
```

In the GET handler, before `res.json(...)`, compute:

```ts
let events: StreamEventsShape = { ...STREAM_EVENTS_DEFAULT };
if (config?.dingtalk_stream_events) {
  try {
    const parsed = JSON.parse(config.dingtalk_stream_events) as Partial<StreamEventsShape>;
    events = { ...STREAM_EVENTS_DEFAULT, ...parsed };
  } catch {
    // Use defaults
  }
}
```

Then add `events` to the `res.json({...})` object, e.g. immediately after `card_template_id`:

```ts
      card_template_id: config?.dingtalk_card_template_id || '',
      events,
```

(Yes, there are now two default blocks — one here, one in `events.ts`. They MUST stay in sync. Cross-reference them with a one-line comment in each that names the other file. This is a deliberate, small DRY violation in exchange for not exporting internal types from `events.ts`. If a third copy ever appears, refactor to a shared constants module.)

- [ ] **Step 2: Update the POST handler (line 489-528)**

Change the body type:

```ts
const { app_key, app_secret, card_template_id, events } = req.body as {
  app_key?: string;
  app_secret?: string | null;
  card_template_id?: string | null;
  events?: unknown;
};
```

After the `secretToSave` block (around line 499-505) and before the `userDb.updateDingTalkStreamConfig(...)` call, add events validation:

```ts
let eventsToSave: string | null | undefined;
if (events === undefined) {
  eventsToSave = undefined; // preserve existing
} else if (events === null) {
  eventsToSave = null; // reset to default
} else if (typeof events === 'object' && events !== null) {
  const e = events as Record<string, unknown>;
  const keys: Array<keyof StreamEventsShape> = [
    'session_completed',
    'session_error',
    'permission_request',
    'permission_card',
  ];
  if (keys.every((k) => typeof e[k] === 'boolean')) {
    const normalised: StreamEventsShape = {
      session_completed: e.session_completed as boolean,
      session_error: e.session_error as boolean,
      permission_request: e.permission_request as boolean,
      permission_card: e.permission_card as boolean,
    };
    eventsToSave = JSON.stringify(normalised);
  } else {
    res.status(400).json({ error: 'events must contain all four boolean keys' });
    return;
  }
} else {
  res.status(400).json({ error: 'events must be an object or null' });
  return;
}
```

Replace the `userDb.updateDingTalkStreamConfig(...)` call (currently line 507) with:

```ts
userDb.updateDingTalkStreamConfig(
  user.id,
  app_key || null,
  secretToSave,
  card_template_id,
  eventsToSave
);
```

- [ ] **Step 3: Typecheck**

Run: `npm run check`
Expected: PASS

- [ ] **Step 4: Smoke-test the round-trip with curl**

Restart the dev server: `npm run dev:stop && npm run dev:start`

Get the session cookie / token for user `test`/`test1234` via the UI or the `/api/auth/login` endpoint. Then:

```bash
# Read
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:$PORT/api/settings/dingtalk/stream | jq '.events'
# Expected: {"session_completed":true,"session_error":true,"permission_request":false,"permission_card":true}

# Write
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"app_key":"AK","events":{"session_completed":false,"session_error":true,"permission_request":true,"permission_card":false}}' \
  http://localhost:$PORT/api/settings/dingtalk/stream
# Expected: {"success":true}

# Read again
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:$PORT/api/settings/dingtalk/stream | jq '.events'
# Expected: {"session_completed":false,"session_error":true,"permission_request":true,"permission_card":false}
```

(If curl auth is fiddly, the equivalent will be testable from the UI in Phase 4 — skip this step and verify in Task 8 instead.)

- [ ] **Step 5: Commit**

```bash
git add server/routes/settings.ts
git commit -m "feat(api): /dingtalk/stream GET/POST carry per-event toggles"
```

---

## Phase 4 — Frontend

### Task 7: `DingTalkSettings.tsx` — state + load + save

**Files:**

- Modify: `src/features/settings/components/DingTalkSettings.tsx:10-29` (types)
- Modify: `src/features/settings/components/DingTalkSettings.tsx:51-95` (state + loaders)
- Modify: `src/features/settings/components/DingTalkSettings.tsx:183-214` (`handleStreamSave`)

- [ ] **Step 1: Add the `DingTalkStreamEvents` type**

After the existing `interface DingTalkEvents` (line 10-14), add:

```ts
interface DingTalkStreamEvents {
  session_completed: boolean;
  session_error: boolean;
  permission_request: boolean;
  permission_card: boolean;
}
```

Extend the `StreamConfig` interface (line 23-29) with `events`:

```ts
interface StreamConfig {
  app_key: string;
  has_app_secret: boolean;
  stream_enabled: boolean;
  connected: boolean;
  card_template_id: string;
  events: DingTalkStreamEvents;
}
```

- [ ] **Step 2: Add state for the four toggles**

In the "Stream settings state" block (line 51-60), add after `streamConnected`:

```ts
const [streamEvents, setStreamEvents] = useState<DingTalkStreamEvents>({
  session_completed: true,
  session_error: true,
  permission_request: false,
  permission_card: true,
});
```

- [ ] **Step 3: Load events from GET response**

In `loadStreamConfig` (line 77-91), inside the `if (response.ok)` block after `setStreamConnected(config.connected);`, add:

```ts
if (config.events) {
  setStreamEvents(config.events);
}
```

- [ ] **Step 4: Send events on save**

In `handleStreamSave` (line 183-214), change the `body` object (currently line 186-189) from:

```ts
const body: Record<string, unknown> = {
  app_key: appKey,
  card_template_id: cardTemplateId || null,
};
```

to:

```ts
const body: Record<string, unknown> = {
  app_key: appKey,
  card_template_id: cardTemplateId || null,
  events: streamEvents,
};
```

Add `streamEvents` to the `useCallback` deps array at line 214: `}, [appKey, appSecret, cardTemplateId, streamEvents]);`

- [ ] **Step 5: Add toggle handler**

Below the existing `toggleEvent` callback (line 162-164), add:

```ts
const toggleStreamEvent = useCallback((key: keyof DingTalkStreamEvents) => {
  setStreamEvents((prev) => ({ ...prev, [key]: !prev[key] }));
}, []);
```

- [ ] **Step 6: Typecheck**

Run: `npm run check`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add src/features/settings/components/DingTalkSettings.tsx
git commit -m "feat(ui): wire stream events state into DingTalkSettings load/save"
```

---

### Task 8: `DingTalkSettings.tsx` — render the four toggles + combination note

**Files:**

- Modify: `src/features/settings/components/DingTalkSettings.tsx:544-568` (insert events panel after card_template_id field, before action buttons)

- [ ] **Step 1: Look up the webhook events panel for style reference**

Read `DingTalkSettings.tsx:267-286` (the webhook `eventDescriptions` map) and the JSX that renders those toggles (search for `toggleEvent` usage in the JSX section, around line 372-392). Match that pattern exactly — same wrapper classes, same toggle widget, same label/description text layout.

- [ ] **Step 2: Add the descriptor map near the top of the component body**

Add this map alongside (or near) the existing `eventDescriptions` constant for the webhook panel. If `eventDescriptions` is defined inside the component, put `streamEventDescriptions` next to it; if outside, do the same.

```ts
const streamEventDescriptions: Record<
  keyof DingTalkStreamEvents,
  { label: string; description: string }
> = {
  session_completed: {
    label: t('dingtalk.stream.events.sessionCompleted', '任务完成'),
    description: t('dingtalk.stream.events.sessionCompletedDesc', '会话完成时推送 markdown 通知'),
  },
  session_error: {
    label: t('dingtalk.stream.events.sessionError', '任务出错'),
    description: t('dingtalk.stream.events.sessionErrorDesc', '会话出错时推送 markdown 通知'),
  },
  permission_request: {
    label: t('dingtalk.stream.events.permissionRequest', '权限请求（文本）'),
    description: t(
      'dingtalk.stream.events.permissionRequestDesc',
      '权限请求时推送 markdown 文本通知'
    ),
  },
  permission_card: {
    label: t('dingtalk.stream.events.permissionCard', '权限请求（交互卡片）'),
    description: t('dingtalk.stream.events.permissionCardDesc', '权限请求时推送可点击的交互卡片'),
  },
};
```

- [ ] **Step 3: Render the four toggles + combination note**

Find the Stream form's `card_template_id` block (line 544-568) — it ends at line 568 with the closing `</div>` of the field. Find the next sibling element (the "Stream Action Buttons" block at line 570). Insert the new panel **between** the `card_template_id` field's closing `</div>` and the "Stream Action Buttons" comment.

Insert:

```tsx
{
  /* Stream Notification Events */
}
<div className="space-y-2 mt-4">
  <label className="block text-sm font-medium text-foreground">
    {t('dingtalk.stream.eventsTitle', '通知事件类型')}
  </label>
  <div className="space-y-2">
    {(Object.keys(streamEventDescriptions) as Array<keyof DingTalkStreamEvents>).map((key) => (
      <div key={key} className="flex items-start gap-3">
        <input
          type="checkbox"
          id={`stream-event-${key}`}
          checked={streamEvents[key]}
          onChange={() => toggleStreamEvent(key)}
          className="mt-1 h-4 w-4 rounded border-border text-blue-600 focus:ring-blue-500"
        />
        <label htmlFor={`stream-event-${key}`} className="flex-1 cursor-pointer">
          <div className="text-sm font-medium text-foreground">
            {streamEventDescriptions[key].label}
          </div>
          <div className="text-xs text-muted-foreground">
            {streamEventDescriptions[key].description}
          </div>
        </label>
      </div>
    ))}
  </div>
  {streamEvents.permission_request && streamEvents.permission_card && (
    <p className="text-xs text-muted-foreground mt-2">
      {t(
        'dingtalk.stream.permissionDualNote',
        '你将同时收到一条 markdown 文本和一张交互卡片（两条独立消息）。'
      )}
    </p>
  )}
</div>;
```

**If the webhook events panel uses a different toggle widget** (e.g. a custom Switch component instead of `<input type="checkbox">`), replace the `<input>` and surrounding markup to match that pattern — visual consistency with the webhook panel is the primary goal. Read line 372-392 first and adapt.

- [ ] **Step 4: Typecheck + lint**

Run: `npm run check`
Expected: PASS

- [ ] **Step 5: Manual UI smoke test**

Start the dev server, log in as `test`/`test1234`, navigate to Settings → DingTalk. Verify:

- The four toggles appear under the AppKey/AppSecret/CardTemplateId fields.
- Defaults match: completed=on, error=on, permission_request=off, permission_card=on.
- Toggling permission_request ON while permission_card is ON shows the combination note.
- Save → reload page → toggles persist as set.

- [ ] **Step 6: Commit**

```bash
git add src/features/settings/components/DingTalkSettings.tsx
git commit -m "feat(ui): render stream per-event toggles with dual-message hint"
```

---

## Phase 5 — Tests

### Task 9: Unit-test the `trySendEvent` × stream events matrix

**Files:**

- Create: `server/__tests__/notifications/events.test.ts`

- [ ] **Step 1: Read the reference test pattern**

Re-read `server/__tests__/notifications/stream-image.test.ts:1-50` to confirm the `jest.unstable_mockModule` + dynamic-import pattern is current.

- [ ] **Step 2: Create the test file with the matrix cases**

Write the file:

```ts
/**
 * Unit tests for trySendEvent's interaction with DingTalkStreamEvents toggles.
 *
 * Strategy:
 *   - Mock @server/database/users to control the resolved Stream config
 *   - Mock the senders (ntfy / webhook / stream markdown) and assert call counts
 *   - One test per matrix case from the spec
 */

import { jest, describe, it, expect, beforeEach } from '@jest/globals';

// ── Mocks (must come before importing the SUT) ─────────────────────────────

const mockGetFirstDingTalkStreamConfig = jest.fn();
const mockGetFirstDingTalkConfig = jest.fn();
const mockGetFirstNtfyConfig = jest.fn();

jest.unstable_mockModule('@server/database/users', () => ({
  userDb: {
    getFirstDingTalkStreamConfig: mockGetFirstDingTalkStreamConfig,
    getFirstDingTalkConfig: mockGetFirstDingTalkConfig,
    getFirstNtfyConfig: mockGetFirstNtfyConfig,
  },
}));

const mockSendDingTalkStreamMarkdown = jest.fn(async () => undefined);
jest.unstable_mockModule('@server/notifications/stream-card-sender', () => ({
  sendDingTalkStreamMarkdown: mockSendDingTalkStreamMarkdown,
  sendDingTalkCard: jest.fn(async () => undefined),
}));

const mockSendDingTalkNotification = jest.fn(async () => undefined);
jest.unstable_mockModule('@server/notifications/dingtalk', () => ({
  sendDingTalkNotification: mockSendDingTalkNotification,
}));

const mockSendNtfyNotification = jest.fn(async () => undefined);
jest.unstable_mockModule('@server/notifications/ntfy', () => ({
  sendNotification: mockSendNtfyNotification,
}));

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

// Dynamic import after mocks
const { notifySessionCompleted, notifySessionError, notifyPermissionRequest } =
  await import('@server/notifications/events');

const STREAM_BASE = {
  id: 1,
  dingtalk_app_key: 'AK',
  dingtalk_app_secret: 'AS',
  dingtalk_stream_enabled: 1,
  dingtalk_card_template_id: null,
  dingtalk_conversation_id: 'cid',
};

function setStreamEvents(eventsJson: string | null) {
  mockGetFirstDingTalkStreamConfig.mockReturnValue({
    ...STREAM_BASE,
    dingtalk_stream_events: eventsJson,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  // Disable ntfy + webhook unless a test opts in.
  mockGetFirstNtfyConfig.mockReturnValue(undefined);
  mockGetFirstDingTalkConfig.mockReturnValue(undefined);
});

describe('trySendEvent — stream events matrix', () => {
  it('C1 defaults (column NULL) — completed & error → markdown; permission → no markdown', async () => {
    setStreamEvents(null);

    notifySessionCompleted('sess-1', '/p', 'ok');
    notifySessionError('sess-2', '/p', 'fail');
    notifyPermissionRequest('sess-3', '/p', 'Bash', 'echo hi');

    // Let microtasks flush
    await new Promise((r) => setImmediate(r));

    expect(mockSendDingTalkStreamMarkdown).toHaveBeenCalledTimes(2); // completed + error
    const titles = mockSendDingTalkStreamMarkdown.mock.calls.map((c) => c[0]);
    expect(titles.some((t) => /完成|completed/i.test(String(t)))).toBe(true);
    expect(titles.some((t) => /出错|error/i.test(String(t)))).toBe(true);
  });

  it('C2 all on — permission triggers a markdown', async () => {
    setStreamEvents(
      JSON.stringify({
        session_completed: true,
        session_error: true,
        permission_request: true,
        permission_card: true,
      })
    );

    notifyPermissionRequest('sess-A', '/p', 'Bash', 'echo hi');

    await new Promise((r) => setImmediate(r));

    expect(mockSendDingTalkStreamMarkdown).toHaveBeenCalledTimes(1);
  });

  it('C3 all off — Stream silent for all three event types', async () => {
    setStreamEvents(
      JSON.stringify({
        session_completed: false,
        session_error: false,
        permission_request: false,
        permission_card: false,
      })
    );

    notifySessionCompleted('s1', '/p', 'ok');
    notifySessionError('s2', '/p', 'fail');
    notifyPermissionRequest('s3', '/p', 'Bash', 'echo hi');

    await new Promise((r) => setImmediate(r));

    expect(mockSendDingTalkStreamMarkdown).not.toHaveBeenCalled();
  });

  it('C5 markdown only, card off — permission gets markdown', async () => {
    setStreamEvents(
      JSON.stringify({
        session_completed: false,
        session_error: false,
        permission_request: true,
        permission_card: false,
      })
    );

    notifyPermissionRequest('s4', '/p', 'Bash', 'echo hi');
    await new Promise((r) => setImmediate(r));

    expect(mockSendDingTalkStreamMarkdown).toHaveBeenCalledTimes(1);
  });

  it('C6 malformed JSON — falls back to defaults', async () => {
    setStreamEvents('{this is not json');

    notifySessionCompleted('s5', '/p', 'ok');
    notifyPermissionRequest('s6', '/p', 'Bash', 'echo hi');
    await new Promise((r) => setImmediate(r));

    // session_completed default = true → 1 markdown; permission default = false → 0
    expect(mockSendDingTalkStreamMarkdown).toHaveBeenCalledTimes(1);
  });

  it('does not call webhook/ntfy senders when those configs are missing', async () => {
    setStreamEvents(null);
    notifySessionCompleted('s7', '/p', 'ok');
    await new Promise((r) => setImmediate(r));

    expect(mockSendDingTalkNotification).not.toHaveBeenCalled();
    expect(mockSendNtfyNotification).not.toHaveBeenCalled();
  });
});
```

**Important — signatures to verify before running:** the `notifySessionCompleted`, `notifySessionError`, `notifyPermissionRequest` arg lists must match the actual exports from `events.ts` (line 355, 368, 285). If the calls above don't compile, **re-read those signatures and adjust the test arguments** — do NOT change the SUT to fit the test.

If `notifyPermissionRequest` requires a `requestId` to send the card (see Task 5 — the card is gated on `requestId && toolName !== 'AskUserQuestion'`), pass a non-null `requestId` in the C2/C5 cases or assert specifically on markdown calls only (which is what the tests above do).

If `userDb.getFirstNtfyConfig` is named differently in `users.ts`, fix the mock to match.

- [ ] **Step 3: Run the test**

Run: `npx jest server/__tests__/notifications/events.test.ts --no-coverage`
Expected: PASS for all 6 cases.

If a test fails because of arg-list mismatch, read `events.ts:285-322,355-382` and re-fit the call.

- [ ] **Step 4: Commit**

```bash
git add server/__tests__/notifications/events.test.ts
git commit -m "test(notifications): cover DingTalkStreamEvents toggle matrix"
```

---

### Task 10: Regression test for the old hardcode

**Files:**

- Create: `server/__tests__/regressions/dingtalk-stream-events-filtering.test.ts`

- [ ] **Step 1: Write the regression test**

This single file pins the bug fix so a future refactor that resurrects the hardcoded `event.type !== 'permission_request'` will fail.

```ts
/**
 * Regression: stream channel must respect per-event toggles.
 *
 * Before this fix, server/notifications/events.ts gated the stream markdown
 * send on a hardcoded `event.type !== 'permission_request'`, ignoring user
 * preferences entirely. After the fix, the stream markdown for permission_request
 * is sent iff streamConfig.events.permission_request is true.
 *
 * This test reuses the same mocking pattern as
 * server/__tests__/notifications/events.test.ts.
 */

import { jest, describe, it, expect, beforeEach } from '@jest/globals';

const mockGetFirstDingTalkStreamConfig = jest.fn();
const mockGetFirstDingTalkConfig = jest.fn();
const mockGetFirstNtfyConfig = jest.fn();

jest.unstable_mockModule('@server/database/users', () => ({
  userDb: {
    getFirstDingTalkStreamConfig: mockGetFirstDingTalkStreamConfig,
    getFirstDingTalkConfig: mockGetFirstDingTalkConfig,
    getFirstNtfyConfig: mockGetFirstNtfyConfig,
  },
}));

const mockSendDingTalkStreamMarkdown = jest.fn(async () => undefined);
jest.unstable_mockModule('@server/notifications/stream-card-sender', () => ({
  sendDingTalkStreamMarkdown: mockSendDingTalkStreamMarkdown,
  sendDingTalkCard: jest.fn(async () => undefined),
}));

jest.unstable_mockModule('@server/notifications/dingtalk', () => ({
  sendDingTalkNotification: jest.fn(async () => undefined),
}));
jest.unstable_mockModule('@server/notifications/ntfy', () => ({
  sendNotification: jest.fn(async () => undefined),
}));
jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

const { notifyPermissionRequest } = await import('@server/notifications/events');

const BASE = {
  id: 1,
  dingtalk_app_key: 'AK',
  dingtalk_app_secret: 'AS',
  dingtalk_stream_enabled: 1,
  dingtalk_card_template_id: null,
  dingtalk_conversation_id: 'cid',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockGetFirstNtfyConfig.mockReturnValue(undefined);
  mockGetFirstDingTalkConfig.mockReturnValue(undefined);
});

describe('Regression: stream permission_request markdown gating', () => {
  it('sends markdown when permission_request:true', async () => {
    mockGetFirstDingTalkStreamConfig.mockReturnValue({
      ...BASE,
      dingtalk_stream_events: JSON.stringify({
        session_completed: false,
        session_error: false,
        permission_request: true,
        permission_card: false,
      }),
    });

    notifyPermissionRequest('s1', '/p', 'Bash', 'echo hi');
    await new Promise((r) => setImmediate(r));

    expect(mockSendDingTalkStreamMarkdown).toHaveBeenCalledTimes(1);
  });

  it('does NOT send markdown when permission_request:false (replaces old hardcode)', async () => {
    mockGetFirstDingTalkStreamConfig.mockReturnValue({
      ...BASE,
      dingtalk_stream_events: JSON.stringify({
        session_completed: false,
        session_error: false,
        permission_request: false,
        permission_card: false,
      }),
    });

    notifyPermissionRequest('s2', '/p', 'Bash', 'echo hi');
    await new Promise((r) => setImmediate(r));

    expect(mockSendDingTalkStreamMarkdown).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the test**

Run: `npx jest server/__tests__/regressions/dingtalk-stream-events-filtering.test.ts --no-coverage`
Expected: PASS for both cases.

- [ ] **Step 3: Final full check**

Run: `npm run check`
Expected: PASS (typecheck + lint + format)

Then: `npx jest --no-coverage server/__tests__/notifications/events.test.ts server/__tests__/regressions/dingtalk-stream-events-filtering.test.ts`
Expected: 8 passing tests across 2 files.

- [ ] **Step 4: Commit**

```bash
git add server/__tests__/regressions/dingtalk-stream-events-filtering.test.ts
git commit -m "test(regressions): pin per-event gating for stream permission markdown"
```

---

## Final Manual Verification

After all phases are committed:

- [ ] **Migration safety on existing DB**: stop dev server, copy `server/database/auth.db` to a tmp path, run `sqlite3 auth.db.tmp "UPDATE users SET dingtalk_stream_events = NULL WHERE id = 1;"`, start the dev server pointing at the tmp DB (or just rely on the default), confirm the GET endpoint returns the default events JSON.

- [ ] **End-to-end UI**: in the live UI, set Stream toggles to `{completed:false, error:false, permission_request:true, permission_card:true}`. Trigger a real permission request from another session and confirm exactly two DingTalk messages arrive (one markdown + one card). Then flip permission_card off, retry, and confirm only the markdown arrives.

- [ ] **No accidental webhook regression**: confirm the webhook events panel still works exactly as before — toggle one webhook event off, save, reload, verify it persists.

- [ ] **Do NOT merge.** Hand back to the user.

---

## Self-Review Notes

- **Spec coverage**: ✅ Data model (Task 1, 2), backend interface (Task 3), `trySendEvent` rewrite (Task 4), card gate (Task 5), API (Task 6), UI state (Task 7), UI render (Task 8), tests (Task 9, 10). Open-question 1 (AskUserQuestion) explicitly left untouched per spec.
- **Placeholders**: none — every code step shows the code.
- **Type consistency**: `DingTalkStreamEvents` keys are identical across `events.ts`, `users.ts` (stored as JSON string), `settings.ts`, and `DingTalkSettings.tsx`. `DEFAULT_STREAM_EVENTS` block is duplicated **deliberately** in `events.ts` and `settings.ts` with cross-reference comments — flagged in Task 6 Step 1.
- **Risk**: the cross-file default duplication is the highest-risk maintenance hazard. If a third caller needs the default, extract to `shared/constants/dingtalk.ts` at that time.
