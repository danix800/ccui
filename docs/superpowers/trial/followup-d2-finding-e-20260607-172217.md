# followup-d2 finding (e): WS reconnect / fresh-mount toast race (item 68)

- **Date**: 2026-06-07 17:22 UTC
- **Owner**: Gen D2
- **FL item**: `fl-8a14ab67e113-6` (finding-e-ws-snapshot-race)
- **Source verdict**: `docs/superpowers/plans/trial-runs/vc-28-20260607-101522.md`
- **Choice (e1 vs e2)**: **e2 — `sessionStorage` persistence of "toast-seen IDs"**

## Problem (restated)

`vc-28` observed that the first high-severity emit (item 68) directly
after a route change to `/` did NOT fire a toast, while a later
"stabilized" emit (item 69) did. Root cause hypothesis (from vc-28 §41):
the in-memory `prevIdsRef` Set is reset on every component mount, so the
diff against the first incoming WS snapshot is racy — under React
StrictMode (double-invoking the `setSnapshot` updater) the ref may end
up populated with the just-emitted item before the dispatcher's "has?"
check runs.

The same shape produces a complementary UX bug that vc-28 did not
explicitly flag: every full page reload re-fires a toast for every
currently-unread high-severity item, because the fresh mount starts
with `prevIdsRef = new Set()` and the dispatcher treats every item in
the first snapshot as "new".

## Choice: e2 over e1 — trade-offs

| Axis                    | e1 — server `is_new` flag                    | **e2 — sessionStorage seen-ids (chosen)**           |
| ----------------------- | -------------------------------------------- | --------------------------------------------------- |
| Surface area            | Server schema + broadcaster + client         | Client only — one helper + 2 hookups                |
| Broadcast compatibility | Breaks frame contract; needs versioning      | Zero contract change; frame shape untouched         |
| Reload UX               | Server can't know if a tab was reloaded      | sessionStorage survives reload, dies with the tab   |
| Cross-tab semantics     | Server-authoritative ("new since last seen") | Per-tab — each tab independently tracks "seen"      |
| Race robustness         | Still racy if "is_new" computed during burst | Authoritative regardless of broadcast/init ordering |
| Reversibility           | Schema change → painful rollback             | Delete the helper + hook lines, drop sessionStorage |
| Test surface            | Needs server-side fixtures + client mocks    | Pure vitest in jsdom (helper + component render)    |

(e1) would require coordinating server-side state per user/connection,
adding a new field to `inbox.snapshot`/`inbox.unread` frames, and
versioning the WS contract — a much heavier change for the same
client-observable outcome. (e2) lives entirely in the client and is a
strict superset of behavior the React-only fix can deliver: it survives
any source of "prevIdsRef was wiped" — mount, reconnect, reload, even a
StrictMode double-render.

The honest cost of (e2): when a fresh tab is opened (no prior
`sessionStorage`), every currently-unread high-severity item in the
first snapshot is "new to this tab" and would fire a toast. This is
already capped at `MAX_VISIBLE = 3` by `inbox-toast-queue.ts` — the user
sees at most 3 toasts on a brand-new tab, which is acceptable
"here-are-your-pending-alerts" UX (and the alternative — silently
seeding without toasting — would re-introduce the vc-28 race).

## Fix

New helper: `src/utils/inbox-toast-seen.ts`

- `loadSeenIds()` → reads `sessionStorage['ccui.inbox.toast_seen_ids']`
  and returns a `Set<number>`; safe against missing/malformed payloads
  and unavailable storage (SSR, privacy-mode browser).
- `persistSeenIds(ids)` → JSON-encodes, sorts by ID descending (newest
  first since item IDs are monotonic auto-increment), caps to
  `MAX_STORED = 500` (LRU by birth order). Swallows `QuotaExceeded`.
- `recordSeenIds(newIds)` → merges + persists in one call.
- `__test_clearSeenIds()` → test helper.

Hooked into both surfaces:

- `src/components/inbox/InboxSidebarEntry.tsx` — on mount, hydrates
  `prevIdsRef` from `loadSeenIds()` before subscribing. On each
  snapshot frame, unions current item IDs into `prevIdsRef` and calls
  `recordSeenIds(...)`.
- `src/pages/Inbox.tsx` — same hydration in the REST first-paint
  effect, same union/persist in the WS handler.

(The Inbox page already had REST-driven seeding via `prevIdsRef.current
= new Set(data.items.map(...))`, which was _replaced_ by union semantics
so we don't lose IDs across REST/WS handoff.)

## RED → GREEN

New regression: `src/__tests__/regressions/inbox-toast-snapshot-race.test.tsx`

- 6 tests covering: helper round-trip, LRU cap, no re-toast for items
  already in sessionStorage, **does fire** for genuinely-new items when
  other items in the same frame were already seen, second-mount
  silence, storage key format.
- RED proof: `npx vitest run …` on the helper-less pre-fix code reports
  `Failed to resolve import "@/utils/inbox-toast-seen"` — the test
  cannot even load (the symbol does not exist).
- GREEN: 6/6 pass after helper + integration land.

Per Planner brief ("可 squash 模式 — RED + GREEN 同 commit"), the RED
output is captured in this verdict and the test file ships with the
GREEN implementation in a single commit.

## E2E evidence

Session: `s6-triage-inbox-d2-e-snapshot-race` (closed at end).

```
open /login → fill test/test1234 → click Sign In → open / → wait

Initial sessionStorage probe (after sidebar mount, no emits yet):
  storedSeen = [74,73,72,71,70,69,68,67,66,64,…,7]
  (29 IDs — hydrated from REST/WS snapshot via recordSeenIds)
```

### Scenario 1 — emit while page is steady (baseline)

```
force-emit triage=high session=trial-d2-e-quick-… → row 76
wait 800ms

  toasts=1
  text="investigate trial-triage:investigate for trial-d2-e-quick-…"
  storedSeen[0]=76     ← 76 unioned into persistence
```

Screenshot: `/tmp/d2-finding-e-toast-fired.png`.

### Scenario 2 — vc-28 race (reload + immediate emit)

```
reload                                     ← clears in-memory prevIdsRef
wait 500ms                                 ← hydration window
force-emit triage=high session=…race-…     → row 77
wait 1200ms

  toasts=1
  text="investigate trial-triage:investigate for trial-d2-e-race-…"
  storedSeen[0]=77
```

Without the fix this is exactly the vc-28 path that suppressed item 68.
With sessionStorage hydration, `prevIdsRef` is reseeded from the prior
tab's persisted set before the dispatcher sees the first WS frame, so
the diff correctly identifies the just-emitted item as new.

### Scenario 3 — noisy-reload suppression

```
wait 5000ms (let prior toast auto-dismiss)
reload
wait 2500ms

  toasts=0   ← all currently-unread items already in sessionStorage
  seenCount=30
```

Pre-fix behavior would have toasted up to `MAX_VISIBLE` high-severity
items on every reload. Now silent — confirms the persistence path.

### Scenario 4 — fresh-tab fallback (sessionStorage wiped)

```
eval: window.sessionStorage.removeItem('ccui.inbox.toast_seen_ids')
reload
wait 2000ms

  toastCountAfterFreshTab=3   ← MAX_VISIBLE cap
  sample=[
    "investigate trial-triage:investigate for trial-d2-e-…",
    "investigate trial-triage:investigate for trial-vc28h2-…",
    "investigate trial-triage:investigate for trial-vc28h-…",
  ]
```

Confirms the documented fresh-tab trade-off: when no prior `seen` set
exists, currently-unread high-severity items toast (bounded by the
existing queue cap), then `recordSeenIds` populates storage so
subsequent reloads stay quiet (Scenario 3).

Screenshot: `/tmp/d2-finding-e-fresh-tab.png`.

## Regression risk

- **Existing toast logic unchanged** — `dispatchInboxSnapshotForToast`
  signature and semantics untouched, just fed a more durable
  `prevIdsRef`. `src/__tests__/regressions/inbox-toast-trigger.test.tsx`
  (vc-16) still passes (105/105 across `src/__tests__/regressions/`).
- **Storage failure modes** — helper swallows
  `QuotaExceeded`/`SecurityError` and falls back to an empty set,
  which reduces to pre-fix behavior (mildly noisy reload, no
  regression beyond status quo).
- **Cross-tab** — each tab has its own `sessionStorage`, so a second
  tab opened to the app will toast its current snapshot once
  (capped at `MAX_VISIBLE`). Intentional, documented above.
- **LRU eviction** — at 500 stored IDs and current emit rate, eviction
  is a non-issue for any realistic session. If an evicted item is
  re-broadcast it will re-toast, which is acceptable (it's been a long
  time since the user saw it).
- **Reversibility** — delete `src/utils/inbox-toast-seen.ts`, revert the
  `loadSeenIds`/`recordSeenIds` import + 4 call sites, drop the
  regression test. No schema, no protocol, no migration.

## Self-check

| Check                                                                                                                                                                  | Result         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `npx tsc --noEmit`                                                                                                                                                     | pass           |
| `npx eslint src/utils/inbox-toast-seen.ts src/components/inbox/InboxSidebarEntry.tsx src/pages/Inbox.tsx src/__tests__/regressions/inbox-toast-snapshot-race.test.tsx` | pass           |
| `npx vitest run src/__tests__/regressions/inbox-toast-snapshot-race.test.tsx`                                                                                          | pass (6/6)     |
| `npx vitest run src/__tests__/regressions/` (full regression suite)                                                                                                    | pass (105/105) |
| E2E Scenario 1 (steady-state toast)                                                                                                                                    | pass           |
| E2E Scenario 2 (vc-28 race repro)                                                                                                                                      | pass           |
| E2E Scenario 3 (no toast on plain reload)                                                                                                                              | pass           |
| E2E Scenario 4 (fresh-tab capped fallback)                                                                                                                             | pass           |
