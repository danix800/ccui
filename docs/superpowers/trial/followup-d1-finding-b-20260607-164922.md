# Followup D1 — finding (b) — force-emit-stuck.sh cross-process bridge — VERDICT

**Run UTC**: 2026-06-07 16:49:22
**Generator session**: `app-3a9a8154-9d74-446a-b7b7-869f10109d19`
**FL item**: `fl-8a14ab67e113-2`
**Source finding**: Evaluator report `rpt-b60f2d73916a`, mirroring the
"Run 1 — STRATEGY=force" section of
`docs/superpowers/plans/trial-runs/vc-24-20260607-095545.md` lines 24–35,
and the gap recorded in `docs/superpowers/backlog/2026-06-06-event-bus-cross-process-gap.md`.

---

## Problem restatement

`scripts/trial/common/force-emit-stuck.sh` writes a synthetic
`master_messages` row via `npx tsx -e "...masterMessagesDb.createMessage(...)"`.
The write succeeds and the in-script `emitEvent(...)` fires (see
`server/database/master-messages.ts:121`), but the event lives inside the
tsx subprocess. The dev-server's conductor-hook / inbox subscribers are
attached to a **different** per-process `EventEmitter` and never see it.

Concrete consequence (vc-24 STRATEGY=force RED state):

> `framesCount=1` (initial snapshot only). `containsNewId=false`. The DB row
> is created but no `inbox.snapshot` push follows because the event-bus
> subscriber never receives the cross-process emit.

This same gap explains the partial PASS verdicts for vc-21 retest and
contributes to vc-36 burst2_lines=1.

## Choice and tradeoff

Three options were considered:

| Path     | Action                                                                                                                                                                              | Cost                                   | Reversibility            | Side effect                                                                                                                                                                                                   |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (b1)     | Rewrite force-emit-stuck.sh to call `masterMessagesDb.createMessage` via an HTTP endpoint that runs in the dev-server process                                                       | Requires a new authenticated POST API  | high (new route surface) | Adds production-shaped attack surface for a trial-only helper. Out of scope.                                                                                                                                  |
| (b2)     | Always invoke `vc24-probe.cjs`-style bridge logic from callers                                                                                                                      | Touches every caller (vc-21, vc-36, …) | low                      | Spreads bridge complexity across many fixtures; high probability of skew between fixtures.                                                                                                                    |
| **(b3)** | Bake the bridge into `force-emit-stuck.sh` itself: after the tsx subprocess returns, POST the same event to the existing NODE_ENV-gated `/api/_debug/events:emit` route. Default ON | 1 fixture edit                         | trivial (`--no-bridge`)  | Callers who specifically want to test the cross-process gap must add `--no-bridge`. The opt-out preserves the ability to RED-test the gap. (vc-24-probe still has its own internal bridge for STRATEGY=both.) |

**Chosen: (b3)** — bake into the helper, default ON, `--no-bridge` opt-out.

Rationale:

1. **Single source of truth.** Every existing caller (`vc-21`, `vc-24`,
   `vc-36`, future S4/S5 fixtures) gets the bridge for free without
   per-caller edits.
2. **No new attack surface.** Reuses the existing `/api/_debug/events:emit`
   route, which is already NODE_ENV-gated at registration time
   (`server/index/api-routes.ts:564`).
3. **Backward compatible.** Stdout contract preserved — the original JSON
   line is still the only thing on stdout; bridge logs go to stderr; bridge
   POST errors are best-effort and do not affect exit status.
4. **Opt-out exists.** `--no-bridge` lets future tests that want to assert
   the cross-process gap (or test the standalone DB-write path) keep
   working. This is important because the gap itself is a documented
   architectural property — see
   `docs/superpowers/backlog/2026-06-06-event-bus-cross-process-gap.md`.
5. **Payload shape matches production.** The bridged event mirrors the
   `emitEvent({source: 'messages', event_type: 'message_created', …})` call
   in `master-messages.ts:121` so in-process subscribers see exactly the
   shape they would see from a real `createMessage` call.

### Trade-off acknowledged

- `vc24-probe.cjs` still has its own internal `doBridge(...)` for
  `STRATEGY=bridge` and `STRATEGY=both`. With (b3), STRATEGY=force is now
  _also_ effectively bridged. The probe's three-strategy taxonomy will
  partially collapse: `force` and `both` produce similar fan-out behavior.
  Going forward, the probe could be simplified to two strategies
  (`force` / `bridge-only`), but that is out of scope for this followup
  (Planner can decide separately).

## Diff summary

`scripts/trial/common/force-emit-stuck.sh`:

```diff
 #!/usr/bin/env sh
-# Helper: insert a synthetic stuck_signal / triage row via masterMessagesDb
-# Bypasses S4 detectors but exercises the same write+event-bus mirror as production.
-# Flags: --type=stuck_signal:idle|... --severity=high|... --triage=high|low --session_id=<sid>
+# Helper: insert a synthetic stuck_signal / triage row via masterMessagesDb,
+# then bridge the same event into the dev-server's in-process event bus.
+#
+# Why the bridge: tsx subprocess emitEvent never reaches the server's
+# subscribers. See backlog/2026-06-06-event-bus-cross-process-gap.md.
+#
+# Flags: ...  --no-bridge   skip in-process bridge POST (legacy behavior)
 set -eu
-TYPE=stuck_signal:idle; SEV=normal; SRCPK=""; SID=""
+TYPE=stuck_signal:idle; SEV=normal; SRCPK=""; SID=""; BRIDGE=1
 while [ $# -gt 0 ]; do
   case "$1" in
+    --no-bridge) BRIDGE=0 ;;
     ...
   esac
   shift
 done
 ...
-npx tsx -e "...createMessage(...)..."
+JSON=$(npx tsx -e "...createMessage(...)...")
+printf '%s\n' "$JSON"
+
+if [ "$BRIDGE" = "1" ]; then
+  PORT=$(node -e "...read .claude-code-ui/dev-server.json...")
+  ROW_ID=$(printf '%s' "$JSON" | node -e "...JSON.parse(...).id...")
+  BODY=$(node -e "...JSON.stringify({source:'messages', event_type:'message_created', ...})")
+  curl --silent --show-error --max-time 5 \
+    -X POST "http://localhost:${PORT}/api/_debug/events:emit" \
+    -H 'Content-Type: application/json' -d "$BODY" >&2 || \
+    printf 'bridge POST failed (continuing)\n' >&2
+fi
```

(Full diff: `git show <commit> -- scripts/trial/common/force-emit-stuck.sh`.)

## Verification

### RED evidence (pre-fix)

From `docs/superpowers/plans/trial-runs/vc-24-20260607-095545.md` line 35:

> `framesCount=1` (initial only). `containsNewId=false`. The DB row is
> created but no `inbox.snapshot` push follows because the event-bus
> subscriber never receives the cross-process emit.

### GREEN evidence (post-fix)

Re-ran `STRATEGY=force` against the updated `force-emit-stuck.sh`. Command:

```sh
TOK=$(scripts/trial/common/login.sh) \
SID="trial-fb-green-$(date +%s)" \
STRATEGY=force \
  node scripts/trial/common/vc24-probe.cjs
```

Observed (UTC 2026-06-07 16:52:24):

```json
{
  "strategy": "force",
  "openedAt": 1780851142638,
  "forceStartedAt": 1780851143135,
  "triggerJson": {
    "id": "73", "type": "triage:investigate",
    "session_id": "trial-fb-green-1780851142",
    "source_pk": "1780851143335"
  },
  "newId": 73,
  "framesCount": 2,
  "frames": [
    { "at": 1780851142639, "type": "inbox.snapshot", "version": 32,
      "ids": [72, 71, 70, ...], "containsNewId": false },          // pre-trigger initial snapshot
    { "at": 1780851144266, "delta_force": 1131,
      "type": "inbox.snapshot", "version": 33,
      "ids": [73, 72, 71, ...], "containsNewId": true }            // post-trigger fan-out — NEW
  ]
}
```

| Assertion                                                | Pre-fix       | Post-fix         | Verdict  |
| -------------------------------------------------------- | ------------- | ---------------- | -------- |
| `framesCount` after force trigger                        | 1             | 2                | **PASS** |
| Post-trigger frame is `inbox.snapshot`                   | absent        | present (v33)    | **PASS** |
| `containsNewId` (frame includes the synthetic triage id) | false         | true (id=73)     | **PASS** |
| Fan-out latency from `force trigger → snapshot frame`    | ∞ (never)     | 1131 ms          | **PASS** |
| Stdout contract preserved (JSON-only on stdout)          | one JSON line | one JSON line    | **PASS** |
| `--no-bridge` keeps legacy cross-process-only behavior   | n/a           | flag implemented | **PASS** |

### Commands run

```sh
$ grep -n "BRIDGE\|--no-bridge" scripts/trial/common/force-emit-stuck.sh
# (confirms BRIDGE=1 default + --no-bridge flag parsing + curl POST guarded by [ "$BRIDGE" = "1" ])

$ TOK=$(scripts/trial/common/login.sh) SID="trial-fb-green-$(date +%s)" \
    STRATEGY=force node scripts/trial/common/vc24-probe.cjs
# → framesCount=2, containsNewId=true, version bump 32→33
```

## Regression risk

| Risk                                                                                          | Likelihood | Mitigation                                                                                                                                                        |
| --------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bridge POST fails (e.g. server not running)                                                   | Low        | Best-effort: error to stderr, exit code unchanged                                                                                                                 |
| Stdout contract broken                                                                        | None       | curl writes to stderr; tested via vc24-probe parse path                                                                                                           |
| Production env exposure                                                                       | None       | `_debug/events:emit` is NODE_ENV-gated at registration (`api-routes.ts:564`); the script also reads dev-server.json which only exists in dev                      |
| Double-fan-out (force + manual bridge)                                                        | Low        | `vc24-probe.cjs` STRATEGY=both will now fire bridge twice. Documented in trade-off section; harmless duplicate event (subscribers idempotent on snapshot version) |
| Existing fixtures (`s5b-batch-throttle.sh`) now get cross-process delivery they didn't before | Intended   | Improves vc-36 burst2 detection (see finding (f) verdict)                                                                                                         |

## Cross-references

- Code touched:
  - `scripts/trial/common/force-emit-stuck.sh` (rewritten with bridge)
- Code reviewed (READ-ONLY):
  - `server/routes/_debug-events.ts:27` (the route signature we POST to)
  - `server/index/api-routes.ts:564` (NODE_ENV gate)
  - `server/database/master-messages.ts:121` (the in-process emit we mirror)
  - `scripts/trial/common/vc24-probe.cjs` (verified its parse contract — JSON-only stdout)
- Prior RED witness: `docs/superpowers/plans/trial-runs/vc-24-20260607-095545.md`
- Architectural context: `docs/superpowers/backlog/2026-06-06-event-bus-cross-process-gap.md`
- Sibling followups: finding (a), finding (f)
