# V2 Release Blockers — Design Spec

**Date:** 2026-06-01
**Branch:** `feature/v2-release-blockers` (on top of `feature/pge-v2-upgrade` @ be7d2eb1)
**Goal:** fix 5 release blockers found during V2 dogfood acceptance so `feature/pge-v2-upgrade` can merge to `main`.

## Sources

- `docs/superpowers/v2-acceptance-report.md` — full acceptance result (22/22 items, 5 blockers identified)
- `docs/superpowers/v2-acceptance-meta-issues.md` — MI-001..MI-016 catalog

## Scope (5 blockers)

| ID     | Severity | Area                                                  | Decision (locked)                                                                       |
| ------ | -------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------- |
| MI-013 | P0       | `init.sql` v2 columns                                 | Add regression test only — code is already fixed on this branch.                        |
| MI-010 | P1       | auto-dispatch FL-level no-op                          | Branch on `source_type='feature_list'` in `computeAutoDispatchCandidates`.              |
| MI-009 | P1       | `fl_delete` leaves stale locks                        | Cascade lock release in `softDeleteFeatureList`; `report_gen` accepts on deleted FL.    |
| MI-002 | P1       | `max_iterations` is FL-global cap                     | Per-item counting in `harness_tools.py`; top-level safety net.                          |
| MI-016 | P1       | `getDependenciesByFeatureList` blind to FL-level deps | UNION query covering `source_type='feature_list'` and `depends_on_type='feature_list'`. |

Anything else (MI-001/003-008/011/012/014/015) is out of scope.

---

## Bug 1 — MI-013: init.sql v2 columns (regression test only)

### Background

`acc-E4` (gen worktree, on stale `main`) reported `feature_lists` missing `spec_ref` and `auto_dispatch_notify`. The current `feature/pge-v2-upgrade` branch already has both columns (init.sql:339-340) plus runtime migration in `harness-db.ts:86-88`. **The bug as filed is phantom on this branch.**

### What we still do

Add a regression test that builds a fresh DB via `initializeDatabase()` and asserts `PRAGMA table_info(feature_lists)` contains both columns. Future schema drops will break the test.

### Decision (locked)

- No production code changes.
- Test file: `server/__tests__/regressions/db-init-feature-lists-v2-columns.test.ts`
- Acceptance: test passes against current HEAD; test fails if either column is removed from `init.sql`.

---

## Bug 2 — MI-010: auto-dispatch FL-level dep is silent no-op

### Root cause

`server/harness/auto-dispatch.ts:81-106` `computeAutoDispatchCandidates`:

```ts
const item = harnessDb.getFeatureItem?.(dep.source_id);
if (!item || item.status !== 'pending') continue;
```

When a dep is registered with `source_type='feature_list'`, `dep.source_id` is an FL id. `getFeatureItem` returns `undefined` → silent skip. No `warn`, no fallback.

### Fix design

`computeAutoDispatchCandidates` already only deals with feature_item sources. Two changes:

1. **Filter explicitly**: skip non-feature_item sources but emit a `log.warn` so silent no-ops become visible in dev-server logs.
2. **Add a new auto-dispatch path for FL sources**: when an FL has all deps resolved and is sourced by `feature_list`, the FL's **first pending feature_item** (lowest `seq`, status `pending`, has `dispatch_brief`) is the dispatch target. This makes "FL B starts when FL A is approved" actually start a Generator on B's first item.

API surface change: `harnessDb.getDependenciesByTarget` already returns `source_id` only — we need `source_type` too. Extend it (additive, breaks nothing).

### Files

- `server/harness/auto-dispatch.ts` — branch on `dep.source_type`, look up first pending item for FL sources.
- `server/harness/database/harness-db.ts:1752-1765` — add `source_type` to `getDependenciesByTarget` return rows.
- Test: `server/__tests__/regressions/harness-auto-dispatch-fl-source-mi010.test.ts`

### Acceptance

- FL→FL `add_dep(source_type='feature_list', on_resolve='auto_dispatch')` resolves → Generator gets created (via mocked `session-orchestrator`).
- Existing per-item auto-dispatch tests still pass.

---

## Bug 3 — MI-009: `fl_delete` leaves stale locks + `report_gen` rejects on deleted FL

### Root cause

`server/harness/database/harness-db.ts:1958-2012` `softDeleteFeatureList` only sets `deleted_at`; it never clears `feature_items.locked_by`, `locked_at`, `assigned_session_id`. The owner Generator's app session stays alive but the items are soft-deleted, so `report_gen` (which goes through `POST /api/internal/harness/reports`) succeeds at row-insert level, but `update_feature` calls on the items return 404 / "locked by". The acceptance dogfood needed SQL hack to recover.

### Fix design

Two parts, both small:

1. **Cascade lock release inside `softDeleteFeatureList` transaction**: add a single `UPDATE feature_items SET locked_by=NULL, locked_at=NULL, assigned_session_id=NULL WHERE feature_list_id=? AND deleted_at IS NULL` _before_ the items get their `deleted_at` set. (Order matters: clear locks while rows are still un-deleted, then soft-delete.) This is purely defensive — the items will be deleted in the next statement anyway — but it guarantees that any cached lock state in the JS layer agrees with reality if the transaction is observed mid-flight, and it makes the lock-clearing intent explicit in the schema-modifying code.

2. **`report_gen` accepts when owner FL is soft-deleted**: in `server/harness/routes/harness.ts` `POST /api/internal/harness/reports` (around line 1280-1380, the section that 404s when `featureListId` references a deleted FL), let `type='completion'` reports through even when the FL is soft-deleted. Persist the report row, emit a `completion_after_delete` harness event, and return 201 with a warning message. Evaluation reports against deleted FLs still 404 (they have no FL to evaluate).

### Files

- `server/harness/database/harness-db.ts:1958-2012` — cascade lock clear.
- `server/harness/routes/harness.ts` — `POST /reports` `type='completion'` tolerates `deleted_at IS NOT NULL`.
- Tests:
  - `server/__tests__/regressions/harness-fl-delete-lock-release-mi009.test.ts` (lock clearing)
  - `server/__tests__/regressions/harness-report-gen-on-deleted-fl-mi009.test.ts` (post-deletion report acceptance)

### Acceptance

- After `fl_delete`, `SELECT locked_by FROM feature_items WHERE feature_list_id=?` returns all NULL.
- `report_gen({type='completion', featureListId=<deleted-fl>})` returns 201, emits `completion_after_delete` event.
- `report_eval({type='evaluation', featureListId=<deleted-fl>})` still returns 404.

---

## Bug 4 — MI-002: `max_iterations` semantics — per-item

### Root cause

`mcp-server/harness_tools.py:2377-2388` (inside `new_generator`):

```python
sessions = ...  # all harness sessions for this FL
iteration_count = len([s for s in sessions if s.get("role") == "generator"])
if iteration_count >= max_iterations:
    return "Error: max_iterations reached..."
```

For a 22-item FL with `max_iterations=3` (default), the 4th Generator is rejected even though it would work on a never-touched item.

### Fix design

**Decision: (a) per-item counting** with a top-level safety net.

1. **Compute target item id** for the new Generator from input `assigned_items` parameter. If `assigned_items` is missing or empty, fall through to the legacy FL-global cap behaviour (so single-Generator FLs still get capped — backward compat).
2. **Per-item counting**: count existing harness sessions where `role='generator'` and the session's `assigned_items[0] == target_item_id`. Compare against `max_iterations` (semantics now: "retries per item").
3. **Safety net**: also compute `total_gen_cap = max_iterations * item_count + 10` and reject if total generator count exceeds it. Defends against an item that somehow keeps assigning a new Generator forever.

`item_count` = number of non-deleted feature_items in the FL. Fetch via `_get_feature_list_data` (already used). If the lookup fails, use the legacy cap (don't fail open).

### Files

- `mcp-server/harness_tools.py` — `new_generator` safety-valve logic (~line 2377-2388).
- Test: `mcp-server/tests/test_new_generator_per_item_cap_mi002.py` (pytest) OR a JS-side equivalent. **Convention call:** put it in `mcp-server/tests/` if pytest infra exists; otherwise create a TS integration test that drives `new_generator` via HTTP and inspects DB state.

### Acceptance

- 22-item FL, `max_iterations=3`: first 3 generators on item-1 succeed; 4th on item-1 rejected; 1st on item-2 succeeds.
- 1-item FL, `max_iterations=3`: 3rd generator OK, 4th rejected (back-compat).
- Total generator count > `max_iterations * item_count + 10` → rejected (safety net).

### Notes

- No schema change. `max_iterations` column keeps current type/default.
- Semantics change is documented in `new_generator` docstring + the `max_iterations` description in `fl_create`.

---

## Bug 5 — MI-016: `getDependenciesByFeatureList` blind to FL-level deps

### Root cause

`server/harness/database/harness-db.ts:1843-1868`:

```ts
// Find all dependencies where either source or target is in this feature list
const rows = db.prepare(
  `SELECT * FROM harness_dependencies
   WHERE deleted_at IS NULL
     AND (
       (source_type = 'feature_item' AND source_id IN (...))
       OR (depends_on_type = 'feature_item' AND depends_on_id IN (...))
     )
   ORDER BY created_at`
).all(...);
```

When dep is `source_type='feature_list', source_id=<this-fl-id>`, the query has no clause to match it. UI Dependencies tab always shows "No dependencies defined".

### Fix design

UNION two queries:

1. Existing item-scoped query (unchanged).
2. New FL-scoped query: `WHERE source_type='feature_list' AND source_id=? OR depends_on_type='feature_list' AND depends_on_id=?`.

Both deduplicated by dep `id` then sorted by `created_at`.

Edge case: `itemIds.length === 0` (FL with zero items but with FL-level deps) currently returns `[]` early. Move the early-return after the FL-scoped query.

### Files

- `server/harness/database/harness-db.ts:1843-1868`
- Test: `server/__tests__/regressions/harness-get-deps-by-fl-mi016.test.ts`

### Acceptance

- `add_dep(source_type='feature_list', source_id='fl-A', depends_on_type='feature_list', depends_on_id='fl-B')` then `getDependenciesByFeatureList('fl-A')` returns the dep.
- Mixed: an FL with both FL-level and item-level deps returns both, ordered by `created_at`, no duplicates.
- FL with zero items but FL-level deps returns the deps (no early return).

---

## Cross-cutting

### TDD discipline

Every Generator must:

1. Write the failing regression test first.
2. Run it to verify it fails for the documented reason.
3. Implement the fix.
4. Run the test again, expect pass.
5. Run `npm run check` (typecheck + lint + format).
6. `safe_commit` with the test + fix together.

### Logger discipline

All new code uses `createLogger(import.meta.url)` (TS) or the existing Python logger pattern (`mcp-server/harness_tools.py`). No `console.*`.

### Commit / merge

- Each Generator commits to a sub-worktree (`.subs/g-*` per `new_generator` default).
- `safe_commit` cherry-picks back to the driver worktree (`feature/v2-release-blockers`).
- Final merge from `feature/v2-release-blockers` → `feature/pge-v2-upgrade` → `main` is the user's call, **not** this sprint's.

### Independence

Bugs do not share files except:

- MI-009 (cascade lock release) and MI-010 (auto-dispatch FL source) both touch `server/harness/database/harness-db.ts`, but in disjoint regions (1958-2012 vs. 1752-1765). Each Generator's `safe_commit` should rebase / merge cleanly.
- MI-013 (test only), MI-002 (Python only), MI-016 (TS, different region in same file as MI-009 — 1843-1868 vs. 1958-2012, also disjoint).

→ All 5 Generators can dispatch in parallel.

### Out of scope (explicit)

- Sub-worktree pathspec bug (MI-006) — avoid via standard `safe_commit` flow; do not attempt a fix.
- FL-level `fl_update_meta` / runtime `max_iterations` override — not needed once per-item counting is in.
- UI changes — Dependencies tab fix will be automatic once `getDependenciesByFeatureList` returns FL-level rows; no front-end work needed.
- Anything in `feature/pge-v2-upgrade` itself — we only add commits on top.
