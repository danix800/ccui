# Spec: Conductor Trial Test Plan (S0–S6 Full-Stack Smoke + Non-Functional)

> **Scope of this spec**
> This is **not** a re-implementation of S0–S6 PGE acceptance. It defines a 37-criterion **trial-mode binary judgment** (works / does not work) over the shipped S0–S6 stack on `feature/s6-triage-inbox`. Internal/whitebox conditions covered by earlier PGE remain trusted; trial focuses on (a) end-to-end user-observable paths and (b) operationally important failure modes that the trial environment is most likely to expose.

**Related specs** — each `vc-NN` cites the spec section it derives from:

- `2026-06-04-conductor-and-task-layer-roadmap.md`
- `2026-06-04-unified-task-layer-design.md` (S0/S1/S2)
- `2026-06-04-s3-event-bus-design.md` (S3)
- `2026-06-04-s4-stuck-signals-design.md` (S4)
- `2026-06-05-s5-conductor-session-design.md` (S5)
- `2026-06-05-hub-agent-design.md` (S5b)
- `2026-06-05-s6-triage-inbox-design.md` (S6)

---

## 1. Hardening rules (apply to every vc)

1. **Triggers are scripts.** Each detector/signal/route is exercised by `scripts/trial/<id>.sh`. No "let X happen" wording.
2. **Assertions are machine-checkable.** No "reasonable" / "should" / "normal". Every check is `assert <expr>` or `expect <value>`.
3. **Trial thresholds override at DB.** The 3-tier override (`server/utils/knowledge-config.ts:484-507`) is exercised via SQL writes into `knowledge_config`. No spec extension required.
4. **Auth token first.** Every authenticated call uses `TOKEN=$(curl -s -X POST $BASE/api/auth/login -d ...)`; credentials `test/test1234`.
5. **`data-testid` selectors.** S6 G7 added them (commit `2eb93170`); any additional selectors required by vc-23..28 are listed in §4.
6. **State isolation per vc.** Each script captures `RUN_START=$(date +%s%3N)` before action, scopes every SELECT with `created_at >= $RUN_START`, deletes its own residue on exit.
7. **DAG honoured.** Dependencies: `S3 ⊂ S4 ⊂ S5 ⊂ {S5b, S6}`; pre-flight precedes everything.
8. **Test sessions land in `.claude-code-ui/test-sessions/`** (per AGENT.md), never inside the worktree or main project root.
9. **Dev-server sanity is vc-00** — `npm run dev:status` running + `/health` 200 must precede everything.
10. **Idempotent contract** — every script follows `reset → act → assert → cleanup`.

---

## 2. Trial-mode configuration (vc-02 applies; vc-34 verifies removal)

Applied via a single shell snippet (`scripts/trial/common/apply-trial-config.sh`) issuing `INSERT OR REPLACE INTO knowledge_config(key,value) VALUES (?,?)` rows, then `npm run dev:stop && npm run dev:start` so the cached config (TTL in `knowledge-config.ts`) reloads:

| key                                        | trial value         | rationale                                                    |
| ------------------------------------------ | ------------------- | ------------------------------------------------------------ |
| `stuck_signals.idle_minutes`               | `1`                 | default 30 too slow for trial loop                           |
| `stuck_signals.retry_loop_window_minutes`  | `1`                 | window short enough to inject 3 flips in ~30s                |
| `stuck_signals.timeout_minutes`            | `1`                 | trip after 60s                                               |
| `stuck_signals.error_storm_window_minutes` | `1`                 | window short enough to inject 5 fails in ~30s                |
| `stuck_signals.error_storm_count`          | `5`                 | unchanged (default) — explicit so trial reset is unambiguous |
| `conductor.enabled`                        | `true`              | S5 master switch                                             |
| `conductor.debounce_seconds`               | `2`                 | trial loop                                                   |
| `conductor.dedup_window_seconds`           | `30`                | trial loop                                                   |
| `conductor_hub.enabled`                    | `true`              | S5b master switch                                            |
| `conductor_hub.min_gap_seconds`            | `2`                 | trial loop (default ≥ 5s)                                    |
| `extractor.enabled`                        | `true` (vc-08 only) | otherwise `false` (vc-07)                                    |
| `extractor.lookback_days`                  | `1`                 | trial loop                                                   |

`vc-34` deletes all of the above rows from `knowledge_config` and verifies the fallback path still functions for the **sink → conductor → inbox** loop (see vc-34 note: detector default-threshold ignition is NOT verified; that path is covered by S4 PGE).

---

## 3. `scripts/trial/` directory contract

Layout:

```
scripts/trial/
├── common/
│   ├── login.sh                  # echoes JWT for $TOKEN=$(./login.sh)
│   ├── apply-trial-config.sh     # vc-02; restarts dev server
│   ├── reset.sh                  # cleanup residue from prior runs
│   └── force-emit-stuck.sh       # writes synthetic stuck_signal:* row via masterMessagesDb (used by vc-16/17/19/34)
├── s0-trigger-todowrite.sh       # vc-04, vc-05
├── s2-extractor-run.sh           # vc-07, vc-08
├── s3-emit-harness.sh            # vc-09 (1/6)
├── s3-emit-scheduler.sh          # vc-09 (2/6)
├── s3-emit-tasks.sh              # vc-09 (3/6)
├── s3-emit-messages.sh           # vc-09 (4/6)
├── s3-emit-session.sh            # vc-09 (5/6)
├── s3-emit-feature-item.sh       # vc-09 (6/6)
├── s3-subscribe-probe.sh         # vc-10 (one-shot WS subscriber)
├── s4-idle.sh                    # vc-12
├── s4-retry-loop.sh              # vc-13
├── s4-timeout.sh                 # vc-14
├── s4-error-storm.sh             # vc-15
├── s5-malformed-json.sh          # vc-35 (stubs out @anthropic-ai/sdk via $CONDUCTOR_LLM_STUB env)
└── s5b-batch-throttle.sh         # vc-36
```

Total: 19 scripts (15 top-level + 4 helpers under `common/`).

> **External-shell-only scripts (post-G0 drift)** — Any script that calls `npm run dev:stop && npm run dev:start` will kill the CCUI session running it. M1+ Generators MUST run these from an external shell (a separate terminal; a `Bash` tool call that survives session death is **not** acceptable). Affected scripts: `apply-trial-config.sh` (vc-02), `s5-malformed-json.sh` (vc-35), `s5b-batch-throttle.sh` (vc-36). The CCUI-side smoke for vc-02 only validates the DB-write + readback portion; the restart is exercised by M1+ runs. Each of these scripts must carry a header comment cross-referencing this caveat.

Every script is **POSIX sh + curl + sqlite3 + node one-liners**, no extra runtime deps. Each script begins with:

```sh
#!/usr/bin/env sh
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-http://localhost:5174}     # dev-manager port; auto-discovered if unset
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
trap 'scripts/trial/common/reset.sh "$RUN_START"' EXIT
```

`common/reset.sh` takes a `$RUN_START` arg and runs targeted `DELETE` statements on tables touched by the script type (parameterised via second arg `--scope=s4|s5|...`).

> **vc-03 fixture precision caveat (post-G0-fix audit)** — `events`, `session_tasks`, and other INT-timestamped tables have a column `DEFAULT (CAST(strftime('%s','now') AS INTEGER)*1000)` — **second-precision floored to ms**. `RUN_START` is captured via `Date.now()` at **ms precision**. If a vc-03 fixture INSERTs a row WITHOUT explicit `created_at`, the row's auto-default may be < `RUN_START` and escape the `reset.sh` `>=` predicate. Mitigations (use one): (a) always provide explicit `created_at=$RUN_START` in INSERTs, (b) `sleep 1` after capturing `RUN_START`, or (c) align `RUN_START` to a second boundary. Surfaced by Evaluator rpt-e365f5dceb8f.

---

## 4. Additional `data-testid` selectors required (for vc-23..28)

S6 G7 added a baseline set (commit `2eb93170`). Trial-only **gap selectors** to be added by M5 task:

| Selector                           | Component               | Used by                |
| ---------------------------------- | ----------------------- | ---------------------- |
| `data-testid="inbox-row"`          | `InboxRow` row root     | vc-27 (already exists) |
| `data-testid="inbox-row-expanded"` | `InboxRowExpanded` body | vc-27 (already exists) |
| `data-testid="inbox-toast"`        | `InboxToast` container  | vc-28 (already exists) |
| `data-testid="inbox-empty"`        | `InboxEmptyState` root  | vc-23 (verify only)    |

No new selectors are required; all are already present per memory entry `407966c9` O8. M5 task is to **verify** their presence, not to add them.

---

## 5. Validation criteria (37 vcs)

> Each `vc-NN` lists **what to assert** in plain text. The corresponding script in §3 emits the trigger. Both must succeed for a vc to be marked complete by Evaluator.

### 5.1 Pre-flight (4)

- **vc-00 — Dev server healthy.**
  Spec ref: AGENT.md "Process Management Rules".
  Trigger: `npm run dev:status`.
  Assert: stdout includes `status: running` AND `curl -sf $BASE/health | jq -r .status` returns `ok` AND `test -f server/database/auth.db`.

- **vc-01 — Login token issued.**
  Spec ref: AGENT.md "Test credentials".
  Trigger: `scripts/trial/common/login.sh`.
  Assert: stdout matches `eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+` (JWT) AND `curl -sf -H "Authorization: Bearer $TOKEN" $BASE/api/auth/user | jq -r .user.username` returns `test`.

- **vc-02 — Trial config applied.**
  Spec ref: §2 of this spec.
  Trigger: `scripts/trial/common/apply-trial-config.sh`.
  Assert: `curl -sf -H "Authorization: Bearer $TOKEN" $BASE/api/settings/knowledge | jq '.configs[]|select(.key=="stuck_signals.idle_minutes").value'` returns `1`; same for all 11 other trial keys (loop the same `.configs[]|select(.key==…).value` shape — the endpoint returns `{configs:[{key,value,…},…]}`, not a flat dict).

- **vc-03 — Reset protocol works.**
  Spec ref: §1 rule 6.
  Trigger: `scripts/trial/common/reset.sh "$RUN_START" --scope=all`.
  Assert: after running, `SELECT COUNT(*) FROM master_messages WHERE created_at >= $RUN_START` = 0 AND `SELECT COUNT(*) FROM events WHERE created_at >= $RUN_START` = 0 AND `SELECT COUNT(*) FROM session_tasks WHERE created_at >= $RUN_START` = 0.

### 5.2 S0–S2 Unified Task Layer (5)

- **vc-04 — S0 TodoWrite persistence.**
  Spec ref: `unified-task-layer-design.md` §7 S0 item 1.
  Trigger: `scripts/trial/s0-trigger-todowrite.sh` (spawns SDK session that calls TodoWrite with 3 todos).
  Assert: `sqlite3 $DB "SELECT COUNT(*) FROM session_tasks WHERE session_id='$SID' AND source='todowrite' AND created_at >= $RUN_START"` = `3`.

- **vc-05 — S0 status transition UPSERTs (no row growth).**
  Spec ref: `unified-task-layer-design.md` §7 S0 item 2.
  Trigger: same script with `MODE=update` flips todo[0] from `pending` → `in_progress`.
  Assert: total row count for the session is still `3` (no insert), and `SELECT status FROM session_tasks WHERE session_id='$SID' AND ordinal=0` returns `'in_progress'`.

- **vc-06 — S1 three-source unified query.**
  Spec ref: `unified-task-layer-design.md` §7 S1 item 1.
  Trigger: pre-seed 1 PGE feature_item, 1 TodoWrite task, 1 scheduler job_run for 3 distinct sessions; invoke `mcp tasks_query` via the harness MCP HTTP endpoint.
  Assert: response array contains exactly one task each of `source='feature_items'`, `'session_tasks'`, `'job_runs'` (assert via `jq '.tasks | group_by(.source) | length'` = `3`).

- **vc-07 — S2 extractor flag-off is silent.**
  Spec ref: `unified-task-layer-design.md` §7 S2 item 1.
  Trigger: set `extractor.enabled=false`, run `scripts/trial/s2-extractor-run.sh --session $SID_NO_TODOS`.
  Assert: no new row appears in `session_tasks` for `$SID_NO_TODOS` (SQL count = 0). (Log-grep sub-assertion dropped 2026-06-06 — symbol/level drift findings rolled into `docs/superpowers/backlog/2026-06-06-event-bus-cross-process-gap.md`; SQL row absence is the authoritative signal.)

- **vc-08 — S2 extractor flag-on + throttle.**
  Spec ref: `unified-task-layer-design.md` §7 S2 items 2 + 4.
  Trigger: set `extractor.enabled=true`; first invocation; wait 1s; second invocation within 30 min.
  Assert: after first invocation `SELECT COUNT(*) FROM session_tasks WHERE session_id='$SID_NO_TODOS' AND source='archaeology' AND created_at >= $RUN_START` ≥ `1`; after second invocation the count is unchanged. (Note: source enum is `'archaeology'` — production `insertExtracted` writes all LLM-extracted tasks under this label; `session_tasks.source` CHECK only permits `('todowrite','archaeology','manual')`. Log-grep sub-assertion dropped 2026-06-06 — symbol/level drift findings rolled into `docs/superpowers/backlog/2026-06-06-event-bus-cross-process-gap.md`; SQL count + TICK_RESULT throttle counter are the authoritative signals.)

### 5.3 S3 Event Bus (3)

- **vc-09 — 6 source hooks all fire.**
  Spec ref: `s3-event-bus-design.md` §14 item 2 + §6.
  Trigger: run all 6 `scripts/trial/s3-emit-*.sh` in series.
  Assert: `sqlite3 $DB "SELECT COUNT(DISTINCT source) FROM events WHERE created_at >= $RUN_START"` = `6`.

- **vc-10 — subscribe SDK backfill + live + unsubscribe.**
  Spec ref: `s3-event-bus-design.md` §14 item 3 + §7.4.
  Trigger: `scripts/trial/s3-subscribe-probe.sh` (Node one-liner opens WS subscription with `backfill_seconds=60`, sources=`['tasks']`, then triggers a TodoWrite, then calls unsubscribe, then triggers another TodoWrite).
  Assert: probe stdout contains (a) ≥ 1 line with `phase=backfill` (b) exactly 1 line with `phase=live` (c) zero lines after the unsubscribe call.

- **vc-11 — `GET /api/events` auth + filter + pagination.**
  Spec ref: `s3-event-bus-design.md` §14 item 4 + §7.5.
  Trigger: 3 curl calls: (1) no auth header → expect 401; (2) `?sources=session&limit=10` → expect ≤ 10 rows, all `source='session'`; (3) `?sources=session&since=<id>&limit=10` → expect next page contains no ids overlapping page 1.
  Assert: each curl exits with expected status code and `jq` assertions pass.

### 5.4 S4 Stuck Signals (4)

- **vc-12 — `idle` detector fires + clears.**
  Spec ref: `s4-stuck-signals-design.md` §6.1 + §14 item 6.
  Trigger: `scripts/trial/s4-idle.sh` (creates session, marks 1 todo `in_progress`, waits ≥ `idle_threshold_seconds + TICK_INTERVAL_MS/1000` ≈ 130 s — TICK_INTERVAL_MS=60_000 means time-based detectors only re-check on the 60 s cadence; bare-threshold waits race the tick. Surfaced during M2 Step 5a, fixture bumped 2026-06-07).
  Assert: within the wait window `sqlite3 $DB "SELECT type FROM master_messages WHERE from_session_id='$SID' AND created_at >= datetime(${RUN_START}/1000,'unixepoch')"` contains `stuck_signal:idle`; after script then writes a synthetic activity event, `SELECT status FROM master_messages WHERE id=$ROW` is `handled` OR a new `clear_signal` row exists.

- **vc-13 — `retry_loop` detector fires.**
  Spec ref: `s4-stuck-signals-design.md` §6.2 + §14 item 6.
  Trigger: `scripts/trial/s4-retry-loop.sh` cycles 5 status transitions (`pending in_progress completed in_progress completed`) yielding 4 FLIP_TYPES events on a single `task_id` within 30 s. Note: `todo_created` (emitted for first sighting AND for any back-to-pending transition per todo-write-recorder.ts:60) is excluded from `FLIP_TYPES` at retry-loop.ts:29, so a naive 4-transition cycle through `pending` would only yield 2 flips and never reach `retry_loop_k=3`. Surfaced during M2 Step 5a 2026-06-07.
  Assert: `SELECT details FROM master_messages WHERE type='stuck_signal:retry_loop' AND created_at >= $RUN_START` returns 1 row; `jq -r .task_id` on details matches the trigger task_id.

- **vc-14 — `timed_out` detector fires.**
  Spec ref: `s4-stuck-signals-design.md` §6.3 + §14 item 6.
  Trigger: `scripts/trial/s4-timeout.sh` creates session, does not finish, waits ≥ `timed_out_threshold_seconds + TICK_INTERVAL_MS/1000` ≈ 130 s (TICK_INTERVAL_MS=60_000; bare-threshold wait races the tick — surfaced during M2 Step 5a, fixture bumped 2026-06-07).
  Assert: `SELECT details FROM master_messages WHERE type='stuck_signal:timed_out' AND from_session_id='$SID' AND created_at >= datetime(${RUN_START}/1000,'unixepoch')` returns 1 row; `jq -r .created_at` on details matches the session's `created_at` (±1000 ms).

- **vc-15 — `error_storm` detector fires.**
  Spec ref: `s4-stuck-signals-design.md` §6.4 + §14 item 6.
  Trigger: `scripts/trial/s4-error-storm.sh` injects 6 `scheduler.job_failed` events within 60 s on one session.
  Assert: `SELECT details FROM master_messages WHERE type='stuck_signal:error_storm' AND from_session_id='$SID' AND created_at >= datetime(${RUN_START}/1000,'unixepoch')` returns 1 row; `jq -r .failure_count` ≥ `5`.

### 5.5 S5 Conductor Session (5)

- **vc-16 — stuck → triage end-to-end.**
  Spec ref: `s5-conductor-session-design.md` §17 item 1.
  Trigger: run vc-12, then wait `debounce_seconds + 10s`.
  Assert: `SELECT type FROM master_messages WHERE created_at >= $RUN_START AND type LIKE 'triage:%'` returns ≥ 1 row; `SELECT json_extract(details,'$.source_signal_id') FROM master_messages WHERE type LIKE 'triage:%' AND created_at >= $RUN_START` matches the stuck row id from vc-12.

- **vc-17 — Severity routing (high vs normal).**
  Spec ref: `s5-conductor-session-design.md` §17 item 3 + §5.
  Trigger: configure `CONDUCTOR_SPAWNER_SPY=/tmp/conductor-spy-$$.log` (env var read by `spawner.ts` test-mode shim — added in M3 task); run vc-14 (high) then vc-12 (normal).
  Assert: spy log line for vc-14 row contains `model=claude-opus-4-7`; spy log line for vc-12 row contains `model=claude-sonnet-4-6`.

- **vc-18 — Flag-off silence + loop prevention.**
  Spec ref: `s5-conductor-session-design.md` §17 items 5 + 6.
  Trigger: set `conductor.enabled=false`; restart; run vc-12; then re-enable, inject synthetic event `source='messages',payload.type='triage:investigate'`.
  Assert: (a) after flag-off run, `SELECT COUNT(*) FROM master_messages WHERE type LIKE 'triage:%' AND created_at >= $RUN_START` = 0; (b) after synthetic triage injection, `cat $CONDUCTOR_SPAWNER_SPY | grep -c spawn` = 0.

- **vc-19 — dedup_window suppresses duplicate triage (blackbox).**
  Spec ref: `s5-conductor-session-design.md` §17 item 2.

  > **Note:** trial verifies the observable behaviour "same `source_pk` within `dedup_window_seconds` produces one triage row". The white-box "bypass S4 UPSERT" guard for the second emit is covered by S5 PGE and is not re-verified here.
  > Trigger: run vc-12; wait for first triage row; force-emit a second `stuck_signal:idle` with the same `source_pk` within 30 s (via `force-emit-stuck.sh --source_pk <same>`).
  > Assert: `SELECT COUNT(*) FROM master_messages WHERE type LIKE 'triage:%' AND created_at >= $RUN_START` = 1.

- **vc-35 — Malformed LLM JSON does not crash subscriber.**
  Spec ref: `s5-conductor-session-design.md` §17 item 4 + §11.
  Trigger: `scripts/trial/s5-malformed-json.sh` sets `CONDUCTOR_LLM_STUB=/tmp/bad.json` containing `{ broken` (the stub mode added to `spawner.ts` in M3 task returns the file contents as the SDK reply); then triggers vc-12.
  Assert: (a) `SELECT COUNT(*) FROM master_messages WHERE type LIKE 'triage:%' AND created_at >= $RUN_START` = 0; (b) `grep -c 'conductor.parse_error' .claude-code-ui/logs/dev-server.log` ≥ 1; (c) after `unset CONDUCTOR_LLM_STUB` + restart + re-trigger vc-12, a triage row appears (subscriber alive).

### 5.6 S5b Conductor Hub (4)

- **vc-20 — `/ws/hub` cold start snapshot.**
  Spec ref: `hub-agent-design.md` §15 item 14.
  Trigger: client opens `/ws/hub` with valid auth, waits 3 s.
  Assert: probe stdout contains 1 line with `type=hub.snapshot` within 2 s of connect (even if `rankings=[]`).

- **vc-21 — stuck → hub ranking E2E.**
  Spec ref: `hub-agent-design.md` §15 "extra tests" E2E item.
  Trigger: run vc-16 (which writes a triage row); wait 5 s.
  Assert: `sqlite3 $DB "SELECT COUNT(*) FROM conductor_hub_rankings WHERE bucket='hot' AND created_at >= $RUN_START"` ≥ 1; the `task_ref` of that row references the same session_id as vc-12's stuck row.

- **vc-22 — `/api/hub/user-signal` whitelist.**
  Spec ref: `hub-agent-design.md` §15 item 8 + §11.2.
  Trigger: POST `{action:'pin', task_ref:'session_tasks:<id>'}` then POST `{action:'kill', task_ref:'session_tasks:<id>'}`.
  Assert: first POST returns 200, `sqlite3 $DB "SELECT action FROM conductor_hub_user_signals WHERE task_ref=? AND created_at >= $RUN_START"` returns `pin`; second POST returns `400` AND no new row inserted.

- **vc-36 — batch router throttle ≥ `min_gap_seconds`.**
  Spec ref: `hub-agent-design.md` §15 item 13.
  Trigger: `scripts/trial/s5b-batch-throttle.sh` injects 10 `stuck_signal:idle` events within 100 ms (via `force-emit-stuck.sh` loop) with `HUB_AGENT_SPY=/tmp/hub-spy-$$.log`; then injects an 11th event 1 s later.
  Assert: (a) `grep -c invoke $HUB_AGENT_SPY` after first burst = `1`; (b) second invocation timestamp - first invocation timestamp ≥ `2000` ms (the configured `conductor_hub.min_gap_seconds`).

### 5.7 S6 Triage Inbox (6)

- **vc-23 — `GET /api/inbox/active` returns triage row + unread count.**
  Spec ref: `s6-triage-inbox-design.md` §10 vc-02 + vc-04 (trial-level).
  Trigger: run vc-16; then `curl -sf -H "Authorization: Bearer $TOKEN" $BASE/api/inbox/active`.
  Assert: response.items has length ≥ 1; response.items contains an item with id matching vc-16's triage row id; `response.unread_count` equals the count of `is_unread=true` items in `response.items`.

- **vc-24 — `/ws/inbox` pushes snapshot on new triage.**
  Spec ref: `s6-triage-inbox-design.md` §10 vc-10.
  Trigger: open `/ws/inbox`; then run vc-16 (which writes a fresh triage row); wait 2 s.
  Assert: probe stdout contains 1 frame with `type=inbox.snapshot` whose `snapshot.items` contains the new triage id.

- **vc-25 — `POST /api/inbox/:id/handle` is idempotent.**
  Spec ref: `s6-triage-inbox-design.md` §10 vc-07.
  Trigger: pick triage row from vc-23; POST handle twice.
  Assert: both responses are 200 with `new_status=handled`; `sqlite3 $DB "SELECT COUNT(*) FROM master_messages WHERE id=$RID AND status='handled'"` = `1` (single row, status set, handled_at not double-written — verify by `SELECT handled_at FROM ...` returns one non-null timestamp).

- **vc-26 — `mark-seen` fans out `inbox.unread` to all sockets for the user.**
  Spec ref: `s6-triage-inbox-design.md` §10 vc-13.
  Trigger: open 2 `/ws/inbox` connections as `test`; POST `/api/inbox/mark-seen`.
  Assert: both probe stdouts contain a frame with `type=inbox.unread` and `unread_count=0` within 2 s.
  Verification: via `agent-browser` skill — 2 tabs, both observe badge clear within 2 s of POST.

- **vc-27 — UI row expand displays `next_steps`.**
  Spec ref: `s6-triage-inbox-design.md` §10 vc-17 / vc-20.
  Trigger: `agent-browser` skill, login `test/test1234`, navigate `/inbox`, click first `[data-testid="inbox-row"]`.
  Assert: `[data-testid="inbox-row-expanded"]` becomes visible AND its text content contains the fixture `next_steps[0].step` string written by vc-16's triage payload; second click collapses (selector no longer matches).

- **vc-28 — High-severity triage triggers toast; low does not.**
  Spec ref: `s6-triage-inbox-design.md` §10 vc-21.
  Trigger: `agent-browser` on `/` (non-inbox route); inject `severity=high` triage via `force-emit-stuck.sh --triage=high`; observe; inject `severity=low`; observe.
  Assert: after high-injection, `[data-testid="inbox-toast"]` is visible within 3 s; after dismiss + low-injection, the selector remains absent for 5 s.

### 5.8 Non-functional (6)

- **vc-29 — Regression isolation.**
  Trigger: (a) `cd /Users/dingfei/Sources/claudecodeui && npm run check`; (b) `cd /Users/dingfei/Sources/claudecodeui/.worktrees/s6-triage-inbox && npm run check`; (c) in (b), run `nl-tests/inbox-badge.test.md`, `nl-tests/inbox-accordion.test.md`, `nl-tests/inbox-toast-severity.test.md` via `agent-browser`.
  Assert: all three commands exit `0`; no test failures in NL test output.

- **vc-30 — Crash recovery (conductor process).**
  Trigger: `ps -o pid,command | grep "[c]onductor"` to find conductor worker pid; `kill -9 <pid>`.
  Assert: within 5 s `curl -sf $BASE/api/inbox/active` still returns 200 (ccui survives); within 30 s either (a) the conductor process auto-restarts (verify with second `ps`), or (b) `.claude-code-ui/logs/dev-server.log` contains `conductor.restart` line. If the trial build has no supervisor and the spec doesn't promise auto-restart, downgrade assertion to "ccui still serves 200" only and record a backlog item — Evaluator may not silently relax this; the spec gap must be explicit.

- **vc-31 — `/ws/inbox` reconnect monotonic version.**
  Trigger: open `/ws/inbox`; record `snapshot.version=v1`; force socket close (`kill -STOP` then `kill -CONT` on the probe, or `iptables`-style block); wait 30 s; reconnect; record `snapshot.version=v2`.
  Assert: `v2 >= v1` (no rollback); items overlap or are an extension of v1 (no orphaned ids that exist in v1 but not v2 unless they transitioned to `handled` during disconnect).

- **vc-32 — DB migration idempotent.**
  Trigger: `npm run dev:stop`; `mv server/database/auth.db /tmp/auth.db.bak.$$`; `npm run dev:start`; `npm run dev:stop`; `npm run dev:start` (second restart).
  Assert: after first restart, `sqlite3 server/database/auth.db "SELECT name FROM sqlite_master WHERE type='table'"` includes all of `session_tasks`, `events`, `master_messages`, `conductor_hub_rankings`, `conductor_hub_history`, `conductor_hub_user_signals`; after second restart, dev-server log contains zero `migration.error` lines.
  Cleanup: restore `/tmp/auth.db.bak.$$` if test residue is unwanted.

- **vc-33 — Concurrent handle on same inbox item.**
  Trigger: pick a pending triage row id `$RID`; fire two `POST /api/inbox/$RID/handle` concurrently via `( curl ... & curl ... & wait )`.
  Assert: both responses are HTTP 200 (idempotent contract); `sqlite3 $DB "SELECT COUNT(*) FROM master_messages WHERE id=$RID AND status='handled'"` = `1`; `sqlite3 $DB "SELECT handled_at FROM master_messages WHERE id=$RID"` returns a single non-null timestamp (single transition).

- **vc-34 — Config default fallback (sink → conductor → inbox).**
  > **Note:** This vc verifies the system survives with zero `knowledge_config` rows. It deliberately does **not** verify detector default-threshold ignition (idle=30 min) — that path is covered by S4 PGE acceptance; trial uses `force-emit-stuck.sh` to inject the stuck row directly, bypassing detectors.
  > Trigger: `DELETE FROM knowledge_config WHERE key LIKE 'conductor.%' OR key LIKE 'conductor_hub.%' OR key LIKE 'stuck_signals.%' OR key LIKE 'extractor.%'`; restart; run `force-emit-stuck.sh --type=stuck_signal:idle`.
  > Assert: within 60 s, a `triage:*` row appears in `master_messages` AND `GET /api/inbox/active` exposes it.

---

## 6. Generator dispatch DAG

After spec + plan + FL land on disk, Generators are dispatched in this order:

```
G1a (vc-00..vc-11)  →  G1b (vc-12..vc-19, vc-35)  →  G2 (vc-20..vc-22, vc-28, vc-36, vc-23..vc-27)
                                                          ↓
                                                       G3 (vc-29..vc-34)
```

Constraints:

- G3 is **strictly serial** after G1a/G1b/G2 — it kills processes, drops the DB, and disconnects WS sockets that would poison parallel runs.
- G1a/G1b/G2 share the **current dev server**; no sub-worktrees (avoids D2 NODE_ENV leak from memory `5f11209c`).
- Planner ping protocol before dispatch: spec/plan commit hash + `fl_stats` snapshot + dispatch payload summary; **no Generator starts until user confirms**.

---

## 7. Out of scope

- Cross-browser visual regression (handled by existing `scripts/visual-regression/`).
- Performance budgets beyond the §11 budgets of each source spec.
- Multi-tenant isolation (S0–S6 ships single-user).
- Recovery from corrupted (not deleted) `auth.db` — beyond vc-32's "delete & recreate" check.
- Backup / restore.
- Hot-reload of `knowledge_config` mid-run (vc-02 explicitly restarts dev server).

---

## 8. Risks

| Risk                                                      | Mitigation                                                                                                                     |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Trial config overrides bleed into next non-trial session  | `common/reset.sh --scope=all` deletes the override rows on exit; vc-34 verifies clean default path                             |
| `force-emit-stuck.sh` becomes a hidden code path          | Script writes through `masterMessagesDb.createMessage` (the same API S4 uses); no SQL bypass; reviewed during M0 fixtures task |
| Conductor LLM stub leaks `CONDUCTOR_LLM_STUB` after vc-35 | M0 task adds explicit `unset` to script trap; restart at end                                                                   |
| Two trial runs on same machine collide on $$ temp files   | All temp paths include `$$`; reset scripts grep by `$RUN_START` not by pid                                                     |
| `agent-browser` session names collide between G2 vcs      | Each G2 task uses session name `s6-trial-vc<NN>` and closes session in script `finally`-equivalent                             |

---

## 9. Acceptance for this spec

This spec is "complete" when:

1. All 37 vcs above have a corresponding `vc_id` row in the harness FL after `fl_create`.
2. Each FL row's `criteria` field is a verbatim copy of the trigger + assert text from §5.
3. The Generator dispatch DAG of §6 is encoded via `add_dep` calls.
4. The 18 scripts in §3 exist on disk and are exec'able (`chmod +x`) — this is M0 of the plan, validated before any Generator starts.
