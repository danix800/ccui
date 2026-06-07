# Followup D1 — finding (a) — allowedRefs vs M4.2 task_ref filter — VERDICT

**Run UTC**: 2026-06-07 16:49:22
**Generator session**: `app-3a9a8154-9d74-446a-b7b7-869f10109d19`
**FL item**: `fl-8a14ab67e113-1`
**Source finding**: Evaluator report `rpt-b60f2d73916a`, mirroring the
"Validation gap" section of `docs/superpowers/trial/vc-21-20260607-082300.md`
lines 59–91.
**Spec ref**: `docs/superpowers/plans/2026-06-06-conductor-trial-test-plan.md` §M4.2.

---

## Problem restatement

The M4.2 brief asserted:

> `SELECT task_ref FROM conductor_hub_rankings WHERE bucket='hot' AND created_at >= $RUN_START` → assert ≥1 row; **verify `task_ref` references vc-12's session id**.

vc-21 retest interpreted the second clause as "task_ref LIKE '%trial-vc21-retest%'"
(the synthetic `session_id` written by `scripts/trial/common/force-emit-stuck.sh`).
The interpretation is unmeetable against the current production invariant:

- `server/services/hub-agent/agent.ts:218,227` builds `allowedRefs` from
  `unifiedTaskService.listAll({})`.
- `unifiedTaskService.listAll` (`server/services/unified-task-service.ts:333`,
  with the three source-table queries at `:249` (`feature_items`), `:276`
  (`session_tasks`), `:307` (`job_runs`)) does NOT include `master_messages`.
- `server/services/hub-agent/agent.ts:96,114` (`validateAgentOutput`) rejects
  any agent output whose `task_ref` is not in `allowedRefs`.
- `force-emit-stuck.sh` writes ONLY to `master_messages`. Its synthetic
  `session_id` has no row in any of the three unified-task source tables.
- Therefore the Claude agent — even when it correctly receives the
  `stuck_signal:idle` event for the synthetic session in `batch_events` —
  **cannot** produce a `task_ref` that references it (would be rejected).
  The agent ranks the existing real `session_tasks` instead.

The brief asserts an outcome the production code is designed to prevent.

## Choice and tradeoff

Two paths were enumerated by the Planner:

| Path     | Action                                                                                           | Cost                                          | Reversibility                                             | Side effect                                                                                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **(a1)** | Update brief §M4.2 to align with `allowedRefs` semantics                                         | 1 markdown edit                               | trivial (revert)                                          | None — spec matches implementation                                                                                                                             |
| (a2)     | Extend `force-emit-stuck.sh` to also insert a `session_tasks` row for the synthetic `session_id` | New tsx-e insertion, possible schema coupling | medium (remove insert, but trial DBs may accumulate rows) | Pollutes the production `session_tasks` table with synthetic rows; outcome dependent on LLM ranking the synthetic row into the hot bucket (non-deterministic). |

**Chosen: (a1)** — update brief.

Rationale:

1. **Implementation correctness.** `validateAgentOutput` is intentionally
   strict: out-of-universe `task_ref`s are a bug-class the production code
   actively defends against. Forcing the trial fixture to circumvent that
   defense in order to make a brief assertion pass would be testing the
   bypass, not the production behavior.
2. **Determinism.** Even if (a2) inserted a `session_tasks` row, there is
   no guarantee the LLM ranker would place it in the _hot_ bucket (the
   brief's specific assertion). Real `session_tasks` rows with genuine
   stuckness signals will often outrank a single synthetic row. (a2)
   replaces a spec mismatch with a flaky-test risk.
3. **Higher-order coverage preserved.** The E2E pipeline assertion
   (`COUNT(*) >= 1` new rankings after stuck emit) already verifies:
   stuck → event-bus → batch-router → Claude → `writeRankingsTx` → broadcast.
   That is the M4.2 goal. Per-session provenance was an over-specification
   that did not add coverage of any new code path.
4. **Cost asymmetry.** (a1) is a one-line spec correction. (a2) requires
   new fixture code, schema coupling, and a non-trivial decision about
   when to clean up the synthetic `session_tasks` rows (or accept that
   `unifiedTaskService.listAll` will return them for the rest of the trial).
5. **Cleanup.** No DB pollution; nothing to revert beyond the markdown edit.

The amended brief now also cross-references this verdict and explicitly
documents WHY synthetic sessions cannot appear in `task_ref`, so future
Generators are not blocked by the same mismatch.

## Diff summary

`docs/superpowers/plans/2026-06-06-conductor-trial-test-plan.md` §M4.2:

```diff
-- [ ] `sqlite3 $DB "SELECT task_ref FROM conductor_hub_rankings WHERE bucket='hot' AND created_at >= $RUN_START"` → assert ≥1 row; verify `task_ref` references vc-12's session id.
+- [ ] `sqlite3 $DB "SELECT task_ref FROM conductor_hub_rankings WHERE bucket='hot' AND created_at >= $RUN_START"` → assert ≥1 row. Each `task_ref` MUST be a member of `unifiedTaskService.listAll({})` (i.e. one of `feature_items` / `session_tasks` / `job_runs` — see `server/services/hub-agent/agent.ts:227` `allowedRefs`). **Note**: synthetic `session_id`s emitted by `scripts/trial/common/force-emit-stuck.sh` exist only in `master_messages` and therefore CANNOT appear as `task_ref` (rejected by `validateAgentOutput`). The new-row assertion verifies the E2E pipeline (stuck signal → batch-router → Claude → writeRankingsTx → broadcast); per-session provenance is intentionally not checked. See `docs/superpowers/trial/followup-d1-finding-a-*.md` for full rationale.
```

## Verification

### RED evidence (pre-edit)

From `docs/superpowers/trial/vc-21-20260607-082300.md`:

| Assertion                             | Pre-edit verdict                                  |
| ------------------------------------- | ------------------------------------------------- |
| `task_ref LIKE '%trial-vc21-retest%'` | **0 rows**, marked **N/A by design** (unmeetable) |

The retest could only assign PARTIAL/PASS-with-gap because the assertion was
self-contradictory against the production invariant.

### GREEN evidence (post-edit)

Re-applying the _same_ fixture run (`vc-21-20260607-082300.md` data is the
canonical witness, since the underlying rankings/messages state is identical):

| Assertion (new brief)                               | Observed                                                                                                   | Verdict  |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------- |
| `COUNT(*) >= 1` new rankings since RUN_START        | 13 rows (1 hot + 6 warm + 6 cool) at ranked_at=1780820520801                                               | **PASS** |
| Every `task_ref` ∈ `unifiedTaskService.listAll({})` | All 13 ranked refs were `session:session_tasks:*` — direct members of `unifiedTaskService.listAll`'s union | **PASS** |
| Synthetic session not in `task_ref` (by design)     | `task_ref LIKE '%trial-vc21-retest%'` = 0 rows — matches new brief note                                    | **PASS** |

The new brief language is satisfied by the existing trial run data with no
re-run required, because the change is purely a textual correction of an
over-specification.

### Commands run

```sh
# Verify M4.2 edit landed
$ grep -n -A 3 "Task M4.2" docs/superpowers/plans/2026-06-06-conductor-trial-test-plan.md
# (output: shows new bullet referencing allowedRefs / validateAgentOutput / followup-d1-finding-a)
```

## Regression risk

**Low.** The change is a one-line markdown correction. No production code
touched. No fixture behavior changed. Downstream Evaluators / Validators
who follow §M4.2 will now see the same data they would have seen before,
just with an assertion they can actually meet.

The `vc-21` retest verdict (`docs/superpowers/trial/vc-21-20260607-082300.md`)
remains valid as-is — it documents PARTIAL-with-gap against the old brief,
which is consistent with this followup that promotes the gap to a spec
correction.

## Cross-references

- vc-21 retest: `docs/superpowers/trial/vc-21-20260607-082300.md`
- Production code reviewed (READ-ONLY):
  - `server/services/hub-agent/agent.ts:96,114,218,227,267`
  - `server/services/unified-task-service.ts:249,276,307,333`
  - `server/database/master-messages.ts:121`
- Sibling followups in this Generator session:
  - finding (b): `docs/superpowers/trial/followup-d1-finding-b-*.md`
  - finding (f): `docs/superpowers/trial/followup-d1-finding-f-*.md`
