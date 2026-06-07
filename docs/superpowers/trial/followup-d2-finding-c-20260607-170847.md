# followup-d2 finding (c): /inbox standalone — missing `inbox-unread-count` testid

- **Date**: 2026-06-07 17:08 UTC
- **Owner**: Gen D2
- **FL item**: `fl-8a14ab67e113-4` (finding-c-inbox-tab-testid)
- **Source verdict**: `docs/superpowers/plans/trial-runs/vc-26-20260607-100755.md`

## Problem (restated)

vc-26 fixture asserts that `/inbox` exposes an element matching
`[data-testid=inbox-unread-count]` and that its content reflects
`snapshot.unread_count` (and updates on `inbox.unread` / snapshot WS frames).

The standalone `/inbox` route does **not** mount the sidebar entry
(`InboxSidebarEntry`), which is the only existing canonical badge in the
codebase carrying that testid. Result: agent-browser navigating directly to
`/inbox` finds nothing matching the selector, so vc-26 was failing for a
purely-DOM reason (no implementation gap in unread bookkeeping itself).

## Fix

`src/pages/Inbox.tsx` — added a header badge alongside the `<h1>Triage Inbox</h1>`
title:

```tsx
<span
  data-testid="inbox-unread-count"
  data-unread-count={unreadCount}
  className={`… ${unreadCount > 0 ? 'bg-rose-600 text-white' : 'border border-border text-muted-foreground'}`}
  aria-label={`${unreadCount} unread inbox items`}
>
  {unreadCount > 99 ? '99+' : unreadCount}
</span>
```

`unreadCount = snapshot?.unread_count ?? 0` — re-renders whenever the page's
existing `setSnapshot` is invoked (which happens on REST first-paint and on
every `inbox.snapshot` / `inbox.unread` WS frame, since the unread-frame
handler already updates `snapshot.unread_count`).

No other files touched. No InboxSidebarEntry change (that mount is unaffected
because /inbox doesn't render the sidebar).

## E2E evidence

Session: `s6-triage-inbox-d2-c-tab-testid` (closed at end).

```
agent-browser open http://localhost:5174/login         → login form
fill test/test1234 → click Sign In → wait 1500ms
open http://localhost:5174/inbox → wait 1500ms

DOM probe (before emit):
  { exists: true, text: '0', count: '0',
    aria: '0 unread inbox items' }

scripts/trial/common/force-emit-stuck.sh --triage=normal --session_id=trial-d2-c-…
  → master_messages row id=74, bridge POST returns {"id":158}

wait 2000ms

DOM probe (after emit):
  { exists: true, text: '1', count: '1',
    aria: '1 unread inbox items',
    classes: '… bg-rose-600 text-white' }
```

Screenshot: `/tmp/d2-finding-c-after-emit.png` (badge rendered red with `1`).

The badge transitioned 0 → 1 within ~2s of the bridge POST, confirming WS
fan-out reaches the standalone page exactly the same way it reaches the
sidebar entry.

## Trade-offs / regression risk

- Header layout: new flex row, padding minor; no impact on existing tab
  switcher below. No CSS bleed observed.
- `99+` clamp matches the convention already used by the sidebar entry
  (`InboxSidebarEntry.displayBadge`), so two surfaces stay visually
  consistent.
- `aria-label` provides accessible name (the visible text alone is just a
  number, which would be ambiguous to assistive tech).
- No backend change. No `inbox.snapshot` / `inbox.unread` frame contract
  change. Reversible by deleting the `<span>` block.
- Did not modify `InboxTabs` testid (`inbox-tabs-active`) so existing
  `vc-22 / vc-23` selectors keep working.

## Self-check

| Check                               | Result |
| ----------------------------------- | ------ |
| `npx tsc --noEmit`                  | pass   |
| `npx eslint src/pages/Inbox.tsx`    | pass   |
| Live `/inbox` page DOM probe        | pass   |
| WS unread broadcast triggers update | pass   |
