# followup-d2 finding (d): InboxRow `data-testid` not on the clickable element

- **Date**: 2026-06-07 17:11 UTC
- **Owner**: Gen D2
- **FL item**: `fl-8a14ab67e113-5` (finding-d-inbox-row-testid)
- **Source verdict**: `docs/superpowers/plans/trial-runs/vc-27-20260607-101039.md`

## Problem (restated)

`src/components/inbox/InboxRow.tsx` (pre-fix) attached
`data-testid={inbox-row-<id>}` to the outer `<div>`, while the actual
click-handler (`setExpanded(v => !v)`) lived on a nested `<button>`. vc-27
worked around this by writing `find first [data-testid=inbox-row-<id>]
button click`, which is brittle (selector drill, and matches any descendant
button — e.g. the action buttons inside the expanded panel).

## Fix

`src/components/inbox/InboxRow.tsx`:

- Removed `data-testid={inbox-row-<id>}` from the outer `<div>`.
- Moved it onto the `<button>` that already owns `onClick`.
- Added `aria-expanded={expanded}` + `aria-controls={item-<id>-expanded}` for
  a11y and to give E2E a non-fragile assertion about open/closed state.

`src/components/inbox/InboxRowExpanded.tsx`:

- Added matching `id={item-<id>-expanded}` so the `aria-controls` reference
  resolves to a real element.

Outer `<div>` kept (still owns `id={item-<id>}` for hash-anchor scroll and
visually groups the row with its expanded panel). Existing testid
`inbox-row-expanded-<id>` and `inbox-row-action-handle-<id>` /
`inbox-row-action-dismiss-<id>` are unchanged.

## Tests

- Existing regression `src/__tests__/regressions/inbox-row-accordion.test.tsx`
  finds the trigger by visible text (`A short summary line`), not by
  testid, so it still passes (`vitest run … 3 passed`).
- No new RED test (per Planner brief: "(c)(d) 是 testid 纯调整，跳 RED
  test，但必须有 agent-browser E2E 报告作证据").

## E2E evidence

Session: `s6-triage-inbox-d2-d-row-testid` (closed at end).

```
open /login → fill test/test1234 → click Sign In → wait
open /inbox → wait

DOM probe (top 3 rows):
  [{ testid: 'inbox-row-74', tag: 'BUTTON', clickable: true,
     ariaExpanded: 'false' },
   { testid: 'inbox-row-73', tag: 'BUTTON', clickable: true,
     ariaExpanded: 'false' },
   { testid: 'inbox-row-72', tag: 'BUTTON', clickable: true,
     ariaExpanded: 'false' }]

find testid inbox-row-74 click → wait 500ms
DOM probe:
  { rowAriaExpanded: 'true',
    rowAriaControls: 'item-74-expanded',
    expandedPresent: true,
    expandedId: 'item-74-expanded' }

find testid inbox-row-74 click → wait 500ms (second click)
DOM probe:
  { rowAriaExpanded: 'false',
    expandedPresent: false }
```

Single-click on `[data-testid=inbox-row-74]` toggled the accordion (open then
close) without any inner-button drill. Screenshot: `/tmp/d2-finding-d-collapse.png`.

## Trade-offs / regression risk

- E2E callers who previously used `[data-testid=inbox-row-<id>] button` to
  reach the trigger will still work (the button now matches both the testid
  and the descendant-`button` selector), but they should migrate to the
  direct testid form — recorded for `vc-27` retest.
- E2E callers who used the outer-row testid as a **container** for `text=`
  scoping (e.g. `[data-testid=inbox-row-<id>] >> text=Re-run …`) will break
  because the button doesn't visually contain the expanded panel. Found
  none in the repo grep (`grep -rn "inbox-row-" src docs`). Trial vc-27 uses
  the separate `inbox-row-expanded-<id>` selector for content assertions.
- `aria-expanded` / `aria-controls`: no existing tests asserted these, so
  pure-additive — and they're standard ARIA, no behavioral surprise.
- Reversible: revert the testid move + drop the two ARIA attrs + drop the
  `id={…-expanded}`.

## Self-check

| Check                                                                                    | Result     |
| ---------------------------------------------------------------------------------------- | ---------- |
| `npx tsc --noEmit`                                                                       | pass       |
| `npx eslint src/components/inbox/InboxRow.tsx src/components/inbox/InboxRowExpanded.tsx` | pass       |
| `npx vitest run src/__tests__/regressions/inbox-row-accordion.test.tsx`                  | pass (3/3) |
| Live `/inbox` DOM probe (testid on BUTTON, single-click toggles)                         | pass       |
