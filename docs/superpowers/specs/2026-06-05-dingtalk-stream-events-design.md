# DingTalk Stream — Per-Event Subscription + Independent Card Switch

**Status**: Draft (design locked, awaiting review)
**Date**: 2026-06-05
**Worktree**: `dingtalk-stream-events`

## Problem

The DingTalk **Stream** notification channel currently has no per-event subscription. The webhook and ntfy channels each expose a `{permission_request, session_completed, session_error}` toggle set, but Stream sends **all** of:

- `session_completed` markdown
- `session_error` markdown
- `permission_request` **interactive card** (unconditional, no markdown twin)

…whenever Stream is enabled. The hardcode lives at `server/notifications/events.ts:199-201`:

```ts
// Stream robot (markdown via OpenAPI) — skip permission_request since it gets an interactive card instead
if (streamConfig && event.type !== 'permission_request') {
  const formatted = formatDingTalk(event);
  sendDingTalkStreamMarkdown(formatted.title, formatted.text).catch(() => {});
}
```

and the unconditional card send at `server/notifications/events.ts:306-320`.

**Users need**:

1. To turn off `session_completed` / `session_error` markdown in Stream without disabling Stream entirely (Stream is also used for receiving approvals, so the channel can't simply be toggled off).
2. To **completely silence** Stream permission notifications when an approval flow is being handled out-of-band — i.e. an independent switch for the permission card.
3. To optionally receive **both** a markdown notice (text-only, easy to read in conversation history) **and** the interactive card for permission requests, in case the card needs more context.

## Solution

Treat permission notification as **two independent event sub-channels** on Stream:

| Sub-channel          | What it sends                                                    |
| -------------------- | ---------------------------------------------------------------- |
| `session_completed`  | markdown via `sendDingTalkStreamMarkdown`                        |
| `session_error`      | markdown via `sendDingTalkStreamMarkdown`                        |
| `permission_request` | markdown via `sendDingTalkStreamMarkdown` (text twin of webhook) |
| `permission_card`    | interactive card via `sendDingTalkCard`                          |

All four are independently toggleable. Per-user storage uses one new TEXT column on the `users` table; UI mirrors the existing webhook events panel.

### Out of scope

- `system_info` events (no per-event control — `trySendSystemEvent` continues to bypass all toggles).
- `AskUserQuestion` cards (already routed through `notifyAskUserQuestion`, which sends only a card; not gated by these toggles for now — see "Open question 1" below).
- Renaming or restructuring webhook/ntfy events columns.

## Data Model

### New column

```
users.dingtalk_stream_events TEXT
```

Stores JSON. `NULL` when unset.

### Shape

```ts
interface DingTalkStreamEvents {
  session_completed: boolean;
  session_error: boolean;
  permission_request: boolean; // markdown text twin
  permission_card: boolean; // interactive card
}
```

### Defaults

Used when the column is `NULL` **or** when the row's JSON is malformed:

```ts
{
  session_completed: true,
  session_error: true,
  permission_request: false,  // matches current hardcode that skips markdown for permissions
  permission_card: true,      // matches current hardcode that always sends the card
}
```

These defaults make the migration a **no-op behaviorally**: existing users see no change. The DB column default may also be set to the same JSON string for symmetry with the existing `ntfy_events` / `dingtalk_events` columns (see `server/database/connection.ts:718, 736`).

### Migration

Append a new column-existence guard in the `users`-table migration block at `server/database/connection.ts` (next to the existing `dingtalk_*` ALTERs, ~line 746–760):

```ts
if (!userColNames3.includes('dingtalk_stream_events')) {
  db.exec(
    `ALTER TABLE users ADD COLUMN dingtalk_stream_events TEXT DEFAULT '{"session_completed":true,"session_error":true,"permission_request":false,"permission_card":true}';`
  );
}
```

(Exact wrapper to match neighbouring style; pick the existing `userColNames*` variable in scope.)

## Backend Changes

### `server/database/users.ts`

1. Extend the `DingTalkConfig` interface (line ~48) with `dingtalk_stream_events?: string | null`.
2. `getDingTalkStreamConfig()` (line 221) — SELECT must include `dingtalk_stream_events`.
3. `getFirstDingTalkStreamConfig()` (line 249) — same SELECT addition.
4. `updateDingTalkStreamConfig()` (line 230) — accept an additional optional `events` JSON string; UPDATE statement must include it.

The JSON parsing / default merging happens in `events.ts` (see below), not in the DB layer — same pattern as `dingtalk_events`.

### `server/notifications/events.ts`

1. **New interface** alongside `DingTalkEvents` (~line 34):

   ```ts
   interface DingTalkStreamEvents {
     permission_request: boolean;
     permission_card: boolean;
     session_completed: boolean;
     session_error: boolean;
   }
   ```

2. **`resolveStreamConfig()` (line 138)** — return events:

   ```ts
   function resolveStreamConfig(): {
     appKey: string;
     appSecret: string;
     events: DingTalkStreamEvents;
   } | null;
   ```

   Parsing logic mirrors `resolveDingTalkConfig()` (line 105). On `NULL` or parse failure, use the defaults block from the Data Model section.

3. **`trySendEvent()` (line 199-201)** — replace the hardcoded `event.type !== 'permission_request'` guard with the events-driven check:

   ```ts
   if (streamConfig) {
     const wantMarkdown =
       (event.type === 'session_completed' && streamConfig.events.session_completed) ||
       (event.type === 'session_error' && streamConfig.events.session_error) ||
       (event.type === 'permission_request' && streamConfig.events.permission_request);
     if (wantMarkdown) {
       const formatted = formatDingTalk(event);
       sendDingTalkStreamMarkdown(formatted.title, formatted.text).catch(() => {});
     }
   }
   ```

   Note: `event.type === 'system_info'` cannot reach `trySendEvent` (it goes through `trySendSystemEvent`), so no explicit handling needed.

4. **`notifyPermissionRequest()` (line 306-320)** — gate the card send on `permission_card`:

   ```ts
   if (requestId && toolName !== 'AskUserQuestion') {
     const streamConfig = resolveStreamConfig();
     if (streamConfig && streamConfig.events.permission_card) {
       sendDingTalkCard(null, { ... }).catch(...)
     }
   }
   ```

5. Export the new type for tests: `export type { ..., DingTalkStreamEvents };`

### `server/routes/settings.ts` (NOT `routes/internal/notifications.ts`)

The task description mentioned `routes/internal/notifications.ts:464-528`, but the actual `/dingtalk/stream` endpoint lives in `server/routes/settings.ts:464-528`. (The `internal/notifications.ts` file is unrelated.) Changes:

1. **GET `/dingtalk/stream` (line 464)** — include `events` in response body (parsed from `dingtalk_stream_events`, falling back to defaults).
2. **POST `/dingtalk/stream` (line 489)** — accept optional `events` field; if undefined, preserve existing; otherwise validate shape (all four boolean keys present) and serialize to JSON for storage.

`/dingtalk/stream/enabled` (line 531) and `/dingtalk/stream/test*` are unchanged.

## Frontend Changes

### `src/features/settings/components/DingTalkSettings.tsx`

Webhook panel uses an `eventDescriptions` map (line 267-286) and renders one toggle per key (line 372-392). Stream panel (line 454+) gets the same treatment with its own descriptor map:

```ts
const streamEventDescriptions: Record<
  keyof DingTalkStreamEvents,
  { label: string; description: string }
> = {
  session_completed: { label: '任务完成', description: '会话完成时推送 markdown 通知' },
  session_error: { label: '任务出错', description: '会话出错时推送 markdown 通知' },
  permission_request: {
    label: '权限请求（文本）',
    description: '权限请求时推送 markdown 文本通知',
  },
  permission_card: { label: '权限请求（交互卡片）', description: '权限请求时推送可点击的交互卡片' },
};
```

(Strings will route through `t()` matching the existing pattern; English fallbacks alongside.)

**State**:

- `streamEvents: DingTalkStreamEvents` — loaded from GET `/dingtalk/stream`.
- `toggleStreamEvent(key)` — local mutation; persists on Save (same flow as webhook).

**Combination hint** — when both `permission_request` **and** `permission_card` are on, render a small muted note **below the four toggles**:

> 你将同时收到一条 markdown 文本和一张交互卡片（两条独立消息）。

(Wording final at implementation time.)

**Layout** — visually align with the webhook events block:

```
[ Heading: 通知事件类型 ]
[ Toggle: 任务完成        ]
[ Toggle: 任务出错        ]
[ Toggle: 权限请求（文本） ]
[ Toggle: 权限请求（交互卡片）]
  ↳ (combination note, conditional)
```

Placement: inside the Stream form, **after** the existing `card_template_id` field, **before** the Save/Test/Toggle buttons.

## Testing

### Unit tests — `server/__tests__/notifications/events.test.ts`

Add cases covering the matrix that actually matters (not all 16 combos):

| Case                          | session_completed | session_error | permission_request | permission_card | Expected                                                                                                                        |
| ----------------------------- | ----------------- | ------------- | ------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| C1 — defaults (column NULL)   | true              | true          | false              | true            | session_completed event → markdown sent; session_error event → markdown sent; permission_request event → no markdown, card sent |
| C2 — all on                   | true              | true          | true               | true            | All four sub-channels fire (markdown twin + card for permission)                                                                |
| C3 — all off                  | false             | false         | false              | false           | Stream silent (markdown and card both skipped); webhook/ntfy unaffected                                                         |
| C4 — only permission_card off | true              | true          | false              | false           | Default behaviour minus the card; useful to confirm we can mute approvals entirely                                              |
| C5 — markdown only, card off  | false             | false         | true               | false           | Permission gets markdown only (no card); session events silent                                                                  |
| C6 — malformed JSON           | n/a               | n/a           | n/a                | n/a             | Falls back to defaults                                                                                                          |

Each case should also assert that webhook and ntfy channels are **unaffected** by the Stream events column.

### Regression test — `server/__tests__/regressions/dingtalk-stream-events-filtering.test.ts`

Single focused test: "permission_request markdown is sent when `permission_request:true` and skipped when `false`; permission_card is sent when `permission_card:true` and skipped when `false`." Locks in the bug-fix behaviour against the previous hardcode.

### Manual verification

- DB migration runs cleanly on a fresh DB and on a DB pre-seeded with `dingtalk_stream_events IS NULL`.
- `GET /dingtalk/stream` returns sensible defaults for a user with no stream events configured.
- Settings UI toggles persist and reload correctly across page refresh.
- With all four toggles on, a tool-permission request produces exactly one markdown message + one card in the DingTalk group; with permission_card off, just markdown; with both off, nothing.

## Open Questions

1. **AskUserQuestion cards** — currently `notifyAskUserQuestion` always sends a card when Stream is enabled and ignores the per-event toggles entirely. Do we want it gated on `permission_card` too? **Default plan: leave it alone** (out of scope; revisit if user reports an issue). Recording here so the implementer doesn't accidentally bundle it in.
2. **Default for new explicit installs** — should the default for `permission_request` (markdown text twin) be `false` (current hardcode behaviour) or `true` (more discoverable)? **Default plan: `false`** to keep the upgrade strictly backward-compatible. Per-installation overrides via UI.

## Non-Goals

- Refactoring webhook/ntfy events columns to a shared schema.
- Per-project (vs per-user) Stream subscriptions.
- New event types (e.g. `session_started`).
- Card-template overrides per event type.

## Implementation Notes for Plan-Writer

- The bulk of risk is in the migration + JSON parsing path. Keep the default-merge logic centralised in `events.ts::resolveStreamConfig()` so a missing-key in the JSON (e.g. when we later add a 5th event) safely falls back instead of being `undefined`.
- The hardcode at `events.ts:199` is the **only** site where `event.type !== 'permission_request'` gates Stream behaviour — search for it before editing to confirm no duplicates have appeared since this spec was written.
- `npm run check` must pass after each phase.
