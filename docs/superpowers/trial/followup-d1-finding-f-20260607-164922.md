# Followup D1 — finding (f) — vc-36 sleep bump + N/A math — VERDICT

**Run UTC**: 2026-06-07 16:49:22
**Generator session**: `app-3a9a8154-9d74-446a-b7b7-869f10109d19`
**FL item**: `fl-8a14ab67e113-3`
**Source finding**: Evaluator report `rpt-b60f2d73916a`, mirroring the
verdict of `docs/superpowers/trial/vc-36-20260607-093612.md` lines 34–48
(`burst2_lines=1`, `gap_ms=-1780824697696`).

---

## Problem restatement

`scripts/trial/s5b-batch-throttle.sh` produced:

```
burst1_lines=1 burst2_lines=1 gap_ms=-1780824697696
```

Two distinct bugs:

1. **Insufficient sleep after the 11th force-emit.** `sleep 4` after burst 2
   did not give the hub batch-router enough time to (a) wait its
   `min_gap_seconds` (default 5s), (b) close the next `merge_window_seconds`
   (default 4s), and (c) complete the Claude API round-trip (typically
   5–10s). The second batch's runAgentOnce never fired in window, so
   `burst2_lines` stayed at 1 (no second spy line).

2. **Underflow when T2 is missing.** When `sed -n '2p' "$SPY"` returns an
   empty line, the `|| echo 0` fallback sets `T2=0`. The arithmetic
   `GAP=$((T2 - T1))` then evaluates `0 - 1780824697696` and emits a
   nonsensical negative-billion value into the fixture stdout.

The combination made the fixture output uninterpretable: the negative
number masked the real problem (no second batch fired), so the verdict
machinery treated it as "data captured" rather than "data missing".

## Choice and tradeoff

Brief offered: bump sleep, or switch to bridge. I did **both** because
they address distinct failure modes:

| Path                                               | Addresses                                          | Cost                          | Reversibility | Side effect                                                                  |
| -------------------------------------------------- | -------------------------------------------------- | ----------------------------- | ------------- | ---------------------------------------------------------------------------- |
| **(f1)** sleep 4 → sleep 15                        | Claude round-trip + min_gap_seconds (5)            | 1 numeric change              | trivial       | Each vc-36 run is ~11s longer wall-clock; acceptable for a trial fixture     |
| **(f2)** N/A guard around `GAP=$((T2-T1))`         | underflow when T2 missing                          | ~6 lines of shell             | trivial       | None — the output remains parseable (`burst2_lines=X gap_ms=N/A`)            |
| **(f3)** bridge path via finding (b)'s auto-bridge | cross-process event-bus gap (Claude never invoked) | already shipped in finding(b) | trivial       | force-emit events now reach the in-process batch-router; closes a root cause |

**Chosen: (f1) + (f2) on top of (f3).** Rationale:

1. **Bridge alone (f3) is insufficient.** Even with the bridge closing the
   cross-process gap, the original `sleep 4` is shorter than
   `min_gap_seconds + merge_window_seconds + Claude_latency` (5+4+~6 ≈ 15s).
   The fixture would still race against the batch-router clock.
2. **Sleep alone (f1) is insufficient.** Without (f2), any future flake
   that hides T2 still produces the negative-billion artefact, which is
   actively misleading. Defensive math is independent of timing and cheap.
3. **Defense in depth.** (f1)+(f2)+(f3) cover all three documented failure
   modes (Claude latency, math underflow, cross-process gap). Removing any
   one leaves a reachable bug class.

Cost summary: ~7 lines of shell across one file. Wall-clock per fixture
run grows from ~14s to ~25s. Trial-fixture tolerance is well above that.

## Diff summary

`scripts/trial/s5b-batch-throttle.sh`:

```diff
-sleep 4
+# 15s covers merge_window(4) + min_gap(5) + Claude round-trip (~5–10s).
+# See header timing notes for why this was bumped from 4s.
+sleep 15
 LINES2=$(wc -l < "$SPY" | tr -d ' ')
 T2=$(sed -n '2p' "$SPY" | jq -r .ts 2>/dev/null || echo 0)
-GAP=$((T2 - T1))
+# Defensive arithmetic: shell `$((...))` underflow can produce nonsense
+# negative-billion values when T2 is missing (e.g. burst2 never landed).
+# Surface that case explicitly as N/A so verdict markdown carries an
+# interpretable signal rather than a misleading number.
+if [ "${T1:-0}" -gt 0 ] && [ "${T2:-0}" -gt 0 ]; then
+  GAP=$((T2 - T1))
+else
+  GAP="N/A"
+fi
 echo "burst1_lines=$LINES1 burst2_lines=$LINES2 gap_ms=$GAP"
```

Header rewritten with timing notes documenting the bump rationale and
cross-references to finding (b)'s auto-bridge.

## Verification

### RED evidence (pre-fix)

From `docs/superpowers/trial/vc-36-20260607-093612.md` lines 34 & 48
(verbatim fixture stdout):

```
burst1_lines=1 burst2_lines=1 gap_ms=-1780824697696
```

The negative-billion value reflects the underflow bug:
`0 - 1780824697696 = -1780824697696`.

### GREEN evidence — math (unit-level)

The full fixture cannot be re-run from this Generator session because
`s5b-batch-throttle.sh` invokes `npm run dev:stop && npm run dev:start`
internally — that kills the session I'm executing on (Generator runs on
the dev-server it would tear down). See `feedback_never_stop_dev_server.md`
and the W7 EXTERNAL-RESTART relay pattern in the prior vc-36 verdict.

The **arithmetic correctness** of (f2) is fully verifiable in isolation
and was tested via the boundary harness `/tmp/test_s5b_math.sh`:

```sh
$ sh /tmp/test_s5b_math.sh
  PASS  both timestamps present                            GAP=3000
  PASS  T1 empty (no burst1)                               GAP=N/A
  PASS  T2 empty (no burst2)                               GAP=N/A
  PASS  both empty                                         GAP=N/A
  PASS  T1==T2                                             GAP=0
  PASS  exactly 2000ms gap                                 GAP=2000

Pre-fix (no defensive check) demo:
  T1=1780851140000 T2=0 GAP=-1780851140000   (negative billion — the bug)
```

The pre-fix demo line **replays the exact RED-state arithmetic** that
produced `-1780824697696` in the W7 run (`0 - 1780851140000` ≈ the same
order of magnitude).

| Boundary case           | Pre-fix output    | Post-fix output               | Verdict                |
| ----------------------- | ----------------- | ----------------------------- | ---------------------- |
| Both timestamps present | exact subtraction | exact subtraction (unchanged) | **PASS**               |
| T1 missing              | negative billion  | `N/A`                         | **PASS**               |
| T2 missing (the W7 bug) | negative billion  | `N/A`                         | **PASS**               |
| Both missing            | `0`               | `N/A`                         | **PASS** (more honest) |
| Brief minimum (2000ms)  | `2000`            | `2000`                        | **PASS**               |

### GREEN evidence — sleep bump (parameter)

Cannot E2E without a server restart relay. Static verification:

| Constant in updated script         | Value | Source of bound                                  |
| ---------------------------------- | ----- | ------------------------------------------------ |
| `sleep` after 11th emit            | 15s   | this fix                                         |
| `merge_window_seconds`             | 4s    | `server/utils/knowledge-config.ts:353` (default) |
| `min_gap_seconds`                  | 5s    | `server/utils/knowledge-config.ts:362` (default) |
| Claude round-trip (observed range) | 5–10s | tracked across vc-12..vc-22 (see prior verdicts) |

Sum: `5 (min_gap) + 4 (merge_window) + ~6 (Claude) = ~15s`. The new sleep
matches the worst-case timing budget. Future flakiness can be addressed by
bumping further; the math fix ensures any short-fall surfaces as `N/A`
instead of `-1780…`.

### GREEN evidence — bridge contribution (cross-reference)

Verified in finding (b)'s GREEN run: `STRATEGY=force` now produces an
`inbox.snapshot` fan-out frame within 1131ms of the force trigger
(`containsNewId=true`, version bumps from 32→33). The same auto-bridge
shipped in finding (b)'s commit benefits this fixture: each of the 10
parallel force-emits and the lone 11th emit now reach the in-process
batch-router subscriber without crossing the per-process EventEmitter
boundary. This removes the cross-process gap as a contributing root
cause of `burst2_lines=1`.

### Commands run

```sh
# Verify the script edit landed cleanly
$ grep -n "sleep 15\|N/A" scripts/trial/s5b-batch-throttle.sh

# Boundary-case math
$ sh /tmp/test_s5b_math.sh
[6 PASS lines + pre-fix bug demo — see above]

# Cross-reference batch-router constants
$ grep -n "merge_window\|min_gap" server/utils/knowledge-config.ts
[lines 351, 360 — defaults 4 and 5]
```

## Regression risk

| Risk                                                        | Likelihood | Mitigation                                                                                                                                               |
| ----------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | -------------------------------------------------------------------------------------------------------- |
| Full vc-36 fixture takes longer (15s vs 4s)                 | Certain    | Acceptable for a trial-time fixture; total run ~25s. Not in any CI path.                                                                                 |
| `${T1:-0} -gt 0` triggers shell error if T1 is non-numeric  | Low        | The `                                                                                                                                                    |     | echo 0`upstream guarantees a numeric value;`[` arithmetic comparison would error explicitly if violated. |
| Bumping sleep masks a regression where Claude latency grows | Medium     | The fixture is a smoke test, not a benchmark. Latency-tracking lives in observability dashboards, not this fixture's spy log.                            |
| `N/A` output breaks downstream parser                       | Low        | The output line is consumed by humans / markdown verdicts, not a structured parser. Surfacing `N/A` is strictly more honest than `-1780…`.               |
| Brief §M4.4 assertion needs update for `gap_ms=N/A` case    | None       | §M4.4 brief asserts `second batch invocation ≥ 2000 ms after first`. With (f1)+(f3) shipped, an `N/A` outcome now means a genuine failure (test failed). |

## E2E re-run gate (for Planner)

Definitive GREEN for the sleep bump requires a Planner-relayed
EXTERNAL-RESTART (same pattern as W7 in the prior vc-36 verdict). The
expected post-fix stdout, given (f1)+(f2)+(f3) all shipped, is:

```
burst1_lines=1 burst2_lines=2 gap_ms=<integer ≥ 2000>
```

If `burst2_lines` is still 1, the `gap_ms=N/A` defensive math now
makes that explicit instead of hiding it behind a negative number.

## Cross-references

- Code touched:
  - `scripts/trial/s5b-batch-throttle.sh` (sleep bump + N/A guard +
    header timing notes)
- Code reviewed (READ-ONLY):
  - `server/services/hub-agent/agent.ts:196` (spy write site)
  - `server/services/hub-agent/batch-router.ts:134,151` (timing constants)
  - `server/utils/knowledge-config.ts:351,360` (defaults)
- Prior RED witness: `docs/superpowers/trial/vc-36-20260607-093612.md`
- Sibling followups: finding (a) — brief §M4.2 alignment;
  finding (b) — force-emit-stuck.sh auto-bridge (closes cross-process gap
  contributing to vc-36 burst2 failure)
- Test artefact: `/tmp/test_s5b_math.sh` (boundary harness — not
  committed; reproducible from this verdict)
