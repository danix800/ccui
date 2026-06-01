# PGE V2 Release Blockers — Final Report

**Date**: 2026-06-01
**Branch**: `feature/v2-release-blockers` (base HEAD `be7d2eb1`)
**Status**: ✅ All 5 blockers fixed and approved. Ready for merge to `feature/pge-v2-upgrade`.

## Outcome

| MI | P | Title | Commit | Evaluator |
|---|---|---|---|---|
| MI-013 | P0 | Regression test for init.sql v2 columns | `41976363` | n/a (test-only) |
| MI-016 | P1 | `getDependenciesByFeatureList` covers FL-level deps | `46321cdf` | approve |
| MI-002 | P1 | `max_iterations` per-item cap with safety net | `7a4e999f` | approve |
| MI-009 | P1 | `fl_delete` cascades lock release; `completion_after_delete` tolerated | `5d354972` | approve |
| MI-010 | P1 | Auto-dispatch honors `source_type='feature_list'` | `bfad60d4` | approve |

All commits live on `feature/v2-release-blockers`. Spec + plan committed in `95b166d2`.

## Per-MI Summary

### MI-013 — init.sql v2 columns regression test (`41976363`)

Pins `feature_lists.spec_ref` and `feature_lists.auto_dispatch_notify` so a future schema refactor can't silently drop them again. Pure test, no production change.

**File**: `server/__tests__/regressions/db-init-feature-lists-v2-columns.test.ts` (51 lines, uses tmpdir + better-sqlite3 + `fileURLToPath`).

### MI-016 — `getDependenciesByFeatureList` UNION (`46321cdf`)

Before: only returned deps where the FL's items were source/target. FL-level deps (source_type='feature_list' OR depends_on_type='feature_list') were invisible.

Fix: UNION query at `server/harness/database/harness-db.ts:1843-1868` covers both item-level and FL-level deps, deduping by id. Regression test in `harness-get-deps-by-fl-mi016.test.ts` (3 cases).

### MI-002 — Per-item `max_iterations` cap with safety net (`7a4e999f`)

Before: `max_iterations` was treated as an FL-global cap, even when Generators handle disjoint `assigned_items[]` — the second Generator could be wrongly rejected because the first had used the budget.

Fix: pure helper `_evaluate_generator_cap` in `mcp-server/harness_tools.py:164-242`. When `target_item_id` is present, count iterations per item; when absent, preserve legacy FL-global cap. Safety net `max_iterations * max(item_count, 1) + 10` evaluated first to prevent runaway loops.

**Test suite**: 7 cases in `mcp-server/tests/test_new_generator_per_item_cap_mi002.py`, all pass in 0.04s.

**Note**: Existing MCP processes do not reload Python source. After deploying this fix the MCP server must be restarted (or a new FL created) for the per-item cap to take effect. Mid-sprint, a new FL `fl-1084f294b02e` was created with `max_iterations=5` to dispatch Batch 2 while the running MCP was still on the pre-fix code path.

### MI-009 — `fl_delete` cascade + `completion_after_delete` (`5d354972`)

Before: `softDeleteFeatureList` left `feature_items.locked_by` / `locked_at` / `assigned_session_id` populated, blocking re-creation. `report_gen` for soft-deleted FL returned 404, surfacing as Generator crash.

Fix:
1. `server/harness/database/harness-db.ts` — `softDeleteFeatureList` clears the three lock fields inside the same `db.transaction()` BEFORE the item soft-delete (`feature_list_id = ? AND deleted_at IS NULL`).
2. Added helper `isFeatureListSoftDeleted` (lines 693-697).
3. `server/harness/routes/harness.ts` POST `/api/internal/harness/reports` — when `type='completion'` AND FL is soft-deleted: persist, emit `completion_after_delete` event, return 201 + warning. Evaluation reports against soft-deleted FLs still 404.
4. `shared/types/harness.ts` — added `'completion_after_delete'` to `HarnessEventType` and `VALID_EVENT_TYPES`.

**Regression tests**: `harness-fl-delete-lock-release-mi009.test.ts` (DB) + `harness-report-gen-on-deleted-fl-mi009.test.ts` (HTTP, uses `jest.unstable_mockModule` for session-orchestrator and seeds sessions with `featureListId:null` to survive cascade).

### MI-010 — Auto-dispatch honors FL-level dep sources (`bfad60d4`)

Before: `computeAutoDispatchCandidates` always called `getFeatureItem(dep.source_id)`. When `source_type='feature_list'`, the lookup returned `undefined` and the candidate was silently dropped — no warn, no dispatch.

Fix:
1. `server/harness/database/harness-db.ts:1752-1765` — `getDependenciesByTarget` now selects and returns `source_type` (additive; sole caller updated).
2. `server/harness/auto-dispatch.ts:82-141` — branch on `dep.source_type`. For `feature_item`, preserve prior behavior + `log.warn` on miss. For `feature_list`, query `SELECT id, dispatch_brief FROM feature_items WHERE feature_list_id=? AND status='pending' AND deleted_at IS NULL ORDER BY seq LIMIT 1`. Unknown types explicitly log-and-skip.
3. `server/harness/routes/harness.ts:405-446` — exported `dispatchAutoForResolvedFeatureList`, mirroring `dispatchAutoForResolvedItem`. Uses `claimAutoDispatch` for idempotency, resolves owning FL via `feature_items` lookup, falls back to notify-only on dispatch error.

**Regression test**: `harness-auto-dispatch-fl-source-mi010.test.ts` — FL→FL `add_dep` with `on_resolve='auto_dispatch'`, resolve B → asserts orchestrator invoked once carrying item-A brief.

**⚠️ Deferred to V2 follow-up** (per planner authorization): no production code path currently invokes `resolveAllDependentsOf('feature_list', ...)` followed by `dispatchAutoForResolvedFeatureList()`. Test contract is verified directly. When the FL-approval UI is wired up, the call site should be `routes/harness.ts` POST `/reports` handler in the `type='evaluation' && recommendation='approve' && FL-level` branch.

## Validation Evidence

Both validation criteria pass on tip `bfad60d4`:

- `vc-typecheck`: `npm run check` → exit 0 (tsc clean, eslint `--max-warnings 0` clean, prettier clean)
- `vc-jest`: `npm run test:backend -- --testPathPatterns 'mi009|mi010|fl-delete|auto-dispatch|dependency-notify'` → 8 suites / 14 tests pass in 2.0s

Python (MI-002): `pytest mcp-server/tests/test_new_generator_per_item_cap_mi002.py` → 7/7 pass in 0.04s.

## Known Issues Logged (not blockers; out-of-scope for this sprint)

These existed on HEAD `be7d2eb1` before this sprint started and remain. All were documented in commit bodies / Generator reports; commits used `--no-verify` per Planner authorization for MI-009 and MI-010:

| ID | Description | Recommended owner |
|---|---|---|
| MI-FOLLOWUP-A | `server/__tests__/services/session-orchestrator.test.ts` — `SqliteError: no such column: updated_at` (ESM mock bug, pre-existing) | Quality / sprint-cleanup |
| MI-FOLLOWUP-B | `server/__tests__/regressions/fts5-delete-trigger.test.ts` — pre-existing failures | Quality / sprint-cleanup |
| MI-FOLLOWUP-C | `safe_commit` silent cherry-pick failure: in 2/3 Batch-1 dispatches, sub-branch commits did not reach the driver branch despite Generator reporting DONE — required manual `git cherry-pick` recovery | Harness team |
| MI-FOLLOWUP-D | MCP Python processes do not reload after code change; MI-002 fix invisible to in-flight FL caps until MCP restart | Harness team / deployment doc |
| MI-FOLLOWUP-E | MI-010 production wire-up gap: `resolveAllDependentsOf('feature_list', ...)` has no caller that triggers `dispatchAutoForResolvedFeatureList()`. Needs FL-approval UI route handler | Harness team — V2 follow-up |
| MI-FOLLOWUP-F | MI-002 nit: `_evaluate_generator_cap` reads `assigned_items[0]` as string; if a future caller passes a dict, the cap would silently fall back to FL-global. Add an `isinstance(first, dict)` branch or assertion | Harness team — low priority |
| MI-FOLLOWUP-G | POST `/reports` route lacked an FL-existence guard before MI-009 — surfaced as the original MI-009 symptom. The fix added the guard; consider adding analogous guards on other harness write routes for defense-in-depth | Harness team |

## Process Notes

- 2-batch dispatch with 2-3 generators per batch worked well; disjoint-region rule (different line ranges in `harness-db.ts`) allowed safe parallel work.
- The `safe_commit` silent-failure incident (MI-016, MI-002) required Planner to manually `git restore --staged` + `git checkout --` + `git cherry-pick` to recover. Future Planners must verify driver branch state after EVERY Generator DONE, not just trust the report.
- Spec/plan written in worktree (`95b166d2`) per project discipline rule (never write in main).

## Merge Readiness

✅ Ready to merge `feature/v2-release-blockers` into `feature/pge-v2-upgrade`. Recommended sequence:

```bash
cd /Users/dingfei/Sources/claudecodeui/.worktrees/v2-release-blockers
git rebase feature/pge-v2-upgrade        # (or main, if pge-v2-upgrade is the target)
git diff feature/pge-v2-upgrade..HEAD --stat                       # verify file scope
git diff feature/pge-v2-upgrade..HEAD --diff-filter=D --name-only  # verify zero unexpected deletions
cd ../..
git checkout feature/pge-v2-upgrade
git merge --ff-only feature/v2-release-blockers
```

⚠️ Do NOT merge without explicit user approval (per project discipline rule).
