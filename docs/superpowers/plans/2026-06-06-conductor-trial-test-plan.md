# Conductor Trial Test Plan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver 37 binary trial-mode vcs over the shipped S0–S6 stack on `feature/s6-triage-inbox`, with fully scripted triggers, machine-checkable assertions, and a DAG that prevents pollution between vcs.

**Architecture:** Three artefact layers — (1) `scripts/trial/*.sh` POSIX fixtures shared by every Generator, (2) per-vc trigger+assert recipes encoded in the FL `criteria` field, (3) light test-mode shims added to `spawner.ts` and `hub-agent/agent.ts` to enable spy-style assertions (vc-17, vc-35, vc-36). No production code change beyond those test-mode shims and the missing `data-testid` selectors (none expected — see spec §4).

**Tech Stack:** POSIX sh, curl, sqlite3 (`server/database/auth.db`), Node one-liners for WS probes (`ws` package already in repo), `agent-browser` skill for UI vcs, harness FL for orchestration.

---

## Spec source of truth

Every task references `docs/superpowers/specs/2026-06-06-conductor-trial-test-plan.md`. Do **not** invent new vcs; if a task seems to require one, stop and escalate.

The 6 source specs (S0–S6) are **frozen**. This plan only adds trial scripts + spies, never patches feature code.

---

## File structure

**Create (under `scripts/trial/`):**

| File                           | Responsibility                                                                              | vcs served                               |
| ------------------------------ | ------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `common/login.sh`              | POST `/api/auth/login`, echo JWT                                                            | vc-01 + every authenticated vc           |
| `common/apply-trial-config.sh` | UPSERT 12 rows into `knowledge_config`, restart dev server                                  | vc-02                                    |
| `common/reset.sh`              | Targeted DELETE of test residue scoped by `RUN_START`                                       | vc-03 + every script trap                |
| `common/force-emit-stuck.sh`   | Insert synthetic `stuck_signal:*` row via `masterMessagesDb.createMessage` (Node one-liner) | vc-16, vc-17, vc-19, vc-28, vc-34, vc-36 |
| `s0-trigger-todowrite.sh`      | Spawn one-shot SDK session that calls TodoWrite                                             | vc-04, vc-05, vc-10                      |
| `s2-extractor-run.sh`          | Invoke task extractor over a target session id                                              | vc-07, vc-08                             |
| `s3-emit-harness.sh`           | Touch a harness object (feature_list create)                                                | vc-09                                    |
| `s3-emit-scheduler.sh`         | Touch a scheduler job_run row                                                               | vc-09                                    |
| `s3-emit-tasks.sh`             | Touch session_tasks (delegates to s0-trigger)                                               | vc-09                                    |
| `s3-emit-messages.sh`          | Touch master_messages (chat)                                                                | vc-09                                    |
| `s3-emit-session.sh`           | Create/end a session                                                                        | vc-09                                    |
| `s3-emit-feature-item.sh`      | Touch feature_items                                                                         | vc-09                                    |
| `s3-subscribe-probe.sh`        | Node one-liner: open WS event subscriber, log frames, unsubscribe                           | vc-10                                    |
| `s4-idle.sh`                   | Create session + 1 todo in_progress + wait 70s                                              | vc-12, vc-16, vc-17, vc-19               |
| `s4-retry-loop.sh`             | 4 task_id flips within 30s                                                                  | vc-13                                    |
| `s4-timeout.sh`                | Long-running session, no completion, 70s wait                                               | vc-14, vc-17                             |
| `s4-error-storm.sh`            | 6 scheduler.job_failed events in 60s                                                        | vc-15                                    |
| `s5-malformed-json.sh`         | Set `CONDUCTOR_LLM_STUB=/tmp/bad.json`, trigger idle, unset, retry                          | vc-35                                    |
| `s5b-batch-throttle.sh`        | 10 force-emit-stuck calls in 100ms + 1 more after 1s                                        | vc-36                                    |

**Modify (production code — light test-mode shims only):**

| File                                   | Change                                                                                                                                                                                                                                                  | vcs served   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `server/services/conductor/spawner.ts` | If `CONDUCTOR_SPAWNER_SPY` env set → append `{ts, model, ctx_hash}` JSONL to file before SDK call. If `CONDUCTOR_LLM_STUB` env set → return file contents as SDK reply instead of calling SDK. Guard both with `process.env.NODE_ENV !== 'production'`. | vc-17, vc-35 |
| `server/services/hub-agent/agent.ts`   | If `HUB_AGENT_SPY` env set → append `{ts, batch_size}` JSONL before invoke. Same NODE_ENV guard.                                                                                                                                                        | vc-36        |

**Create (under `docs/superpowers/specs/`):** spec already created at M0.

**No new tests are added under `server/__tests__/` or `src/__tests__/`** — trial vcs run as shell/agent-browser scripts, not as jest/vitest unit tests. Existing regression tests are gated separately by vc-29.

---

## Milestones

| ID  | Name               | Scope                                      | Validates               |
| --- | ------------------ | ------------------------------------------ | ----------------------- |
| M0  | Fixtures + spies   | 19 scripts + 3 spy shims                   | (gates everything else) |
| M1  | S0–S2 vcs          | vc-04..08 + pre-flight                     | G1a                     |
| M2  | S3–S4 vcs          | vc-09..15                                  | G1a / G1b               |
| M3  | S5 vcs             | vc-16..19, vc-35                           | G1b                     |
| M4  | S5b vcs            | vc-20..22, vc-36                           | G2                      |
| M5  | S6 vcs             | vc-23..28                                  | G2                      |
| M6  | Non-functional vcs | vc-29..34                                  | G3                      |
| M7  | Acceptance rollup  | fl_validate execution + Evaluator sign-off | —                       |

---

## M0: Fixtures + spies

### Task M0.1: `common/login.sh`

**Files:**

- Create: `scripts/trial/common/login.sh`

**LOC budget:** 25 lines. Serves vc-01 + every authenticated vc.

- [ ] **Step 1:** Create script with shebang + `set -eu`. POST to `$BASE/api/auth/login` with `{username:"test",password:"test1234"}`, parse `.token` via `jq -r`, print to stdout. Fail with non-zero exit if jq returns `null`.

```sh
#!/usr/bin/env sh
set -eu
BASE=${BASE:-http://localhost:5174}
TOK=$(curl -sf -X POST "$BASE/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"username":"test","password":"test1234"}' | jq -r .token)
[ -n "$TOK" ] && [ "$TOK" != "null" ] || { echo "login failed" >&2; exit 1; }
printf '%s' "$TOK"
```

- [ ] **Step 2:** `chmod +x scripts/trial/common/login.sh`
- [ ] **Step 3:** Smoke test: `TOKEN=$(./scripts/trial/common/login.sh) && [ -n "$TOKEN" ] && echo OK`
- [ ] **Step 4:** Commit: `git add scripts/trial/common/login.sh && git commit -m "test(trial): add login.sh helper [vc-01]"`

### Task M0.2: `common/apply-trial-config.sh`

**Files:**

- Create: `scripts/trial/common/apply-trial-config.sh`

**LOC budget:** 50 lines. Serves vc-02; restart pattern reused by every config-mutating vc.

- [ ] **Step 1:** Write the 12-key UPSERT loop using `sqlite3` directly on `server/database/auth.db`. End with `npm run dev:stop && npm run dev:start`. Echo final config via `curl /api/settings/knowledge | jq` for visual verification.

```sh
#!/usr/bin/env sh
set -eu
DB=${DB:-server/database/auth.db}
upsert() {
  sqlite3 "$DB" "INSERT INTO knowledge_config(key,value) VALUES('$1','$2') \
    ON CONFLICT(key) DO UPDATE SET value=excluded.value;"
}
upsert stuck_signals.idle_minutes 1
upsert stuck_signals.retry_loop_window_minutes 1
upsert stuck_signals.timeout_minutes 1
upsert stuck_signals.error_storm_window_minutes 1
upsert stuck_signals.error_storm_count 5
upsert conductor.enabled true
upsert conductor.debounce_seconds 2
upsert conductor.dedup_window_seconds 30
upsert conductor_hub.enabled true
upsert conductor_hub.min_gap_seconds 2
upsert extractor.enabled false
upsert extractor.lookback_days 1
npm run dev:stop
npm run dev:start
sleep 3
echo "applied; current config:"
TOKEN=$(scripts/trial/common/login.sh)
curl -sf -H "Authorization: Bearer $TOKEN" "${BASE:-http://localhost:5174}/api/settings/knowledge" \
  | jq '.configs[]|select(.key=="stuck_signals.idle_minutes").value, .configs[]|select(.key=="conductor.enabled").value, .configs[]|select(.key=="conductor_hub.min_gap_seconds").value'
```

- [ ] **Step 2:** `chmod +x` and run; verify `npm run dev:status` returns `running` after script finishes.
- [ ] **Step 3:** Commit: `git add scripts/trial/common/apply-trial-config.sh && git commit -m "test(trial): apply-trial-config helper [vc-02]"`

### Task M0.3: `common/reset.sh`

**Files:**

- Create: `scripts/trial/common/reset.sh`

**LOC budget:** 40 lines. Used in every script's `trap … EXIT`.

- [ ] **Step 1:** Implement with positional args `$1=RUN_START` and `$2=--scope=<all|s0|s4|s5|s5b|s6>`. For each scope, DELETE rows from the matching tables where `created_at >= $RUN_START`. `--scope=all` covers `master_messages`, `events`, `session_tasks`, `conductor_hub_rankings`, `conductor_hub_history`, `conductor_hub_user_signals`. Tolerate "no such table" silently (sqlite returns non-zero; wrap each statement with `|| true`).
- [ ] **Step 2:** Verify with vc-03 inline: capture a `RUN_START`, write 1 row each into the listed tables, call reset, then SELECT COUNT(\*) = 0 for each.
- [ ] **Step 3:** Commit: `git add scripts/trial/common/reset.sh && git commit -m "test(trial): reset.sh residue cleaner [vc-03]"`

### Task M0.4: `common/force-emit-stuck.sh`

**Files:**

- Create: `scripts/trial/common/force-emit-stuck.sh`

**LOC budget:** 60 lines. Bypasses S4 detector; invokes `masterMessagesDb.createMessage` via a Node one-liner. Accepts flags `--type=stuck_signal:idle|...`, `--severity=high|normal|low`, `--source_pk=<id>`, `--triage=high` (for vc-28 direct triage injection).

- [ ] **Step 1:** Implement Node one-liner using path alias resolver `node --experimental-specifier-resolution=node --import ./register-paths.js -e "..."` (check repo for the existing alias loader; if missing, use a tiny inline registration). The script must accept the flags above and write through the **same masterMessagesDb API** that S4 uses (no raw SQL INSERT into `master_messages` — that would skip side effects like the events bus mirror).
- [ ] **Step 2:** Sanity: invoke once with `--type=stuck_signal:idle --severity=normal`; verify the row appears AND a corresponding `source='messages'` row appears in `events` (proves bus mirror fired).
- [ ] **Step 3:** Commit: `git add scripts/trial/common/force-emit-stuck.sh && git commit -m "test(trial): force-emit-stuck helper [vc-16,17,19,28,34,36]"`

### Task M0.5: 6 × `s3-emit-*.sh` source-touch scripts

**Files:**

- Create: `scripts/trial/s3-emit-{harness,scheduler,tasks,messages,session,feature_item}.sh`

**LOC budget:** 20 lines each (≈120 total). Each script triggers a single S3 source hook and waits 500ms for the events row to land.

- [ ] **Step 1:** For each source, identify the cheapest existing API call that triggers the hook (see `s3-event-bus-design.md` §6 hook table). Encode as a 1–2 curl call.
- [ ] **Step 2:** After the trigger, the script SELECTs from `events` filtered by source + `created_at >= $RUN_START` and exits non-zero if 0 rows.
- [ ] **Step 3:** Run all 6 in sequence; verify `SELECT COUNT(DISTINCT source) FROM events WHERE created_at >= $RUN_START` = 6.
- [ ] **Step 4:** Commit: `git add scripts/trial/s3-emit-*.sh && git commit -m "test(trial): 6 source-touch scripts [vc-09]"`

### Task M0.6: `s3-subscribe-probe.sh`

**Files:**

- Create: `scripts/trial/s3-subscribe-probe.sh`

**LOC budget:** 50 lines. Node one-liner using the repo's `ws` package + the event-bus subscriber SDK.

- [ ] **Step 1:** Open WS to `/ws/events?backfill_seconds=60&sources=tasks` with `Authorization` header. For each frame, print `phase=<backfill|live> id=<id>`. After 1 s of no live frames, trigger one TodoWrite via `s0-trigger-todowrite.sh` invoked as a child process. After 3 s, send `{type:'unsubscribe'}` and wait 2 more seconds, then exit.
- [ ] **Step 2:** Verify probe output: ≥1 `phase=backfill` line, exactly 1 `phase=live` line after TodoWrite, no lines after unsubscribe.
- [ ] **Step 3:** Commit: `git add scripts/trial/s3-subscribe-probe.sh && git commit -m "test(trial): event-bus subscribe probe [vc-10]"`

### Task M0.7: 4 × S4 trigger scripts

**Files:**

- Create: `scripts/trial/s4-{idle,retry-loop,timeout,error-storm}.sh`

**LOC budget:** 40 lines each (≈160 total). Each script creates a fresh test session, performs the minimal sequence to trip the detector, waits the trial threshold (70s for idle/timeout, ~30s for retry/error-storm), polls `master_messages` for the expected row.

- [ ] **Step 1 (idle):** Create session via `POST /api/sessions`, write 1 `in_progress` todo via TodoWrite, sleep ≥ threshold + TICK_INTERVAL_MS/1000 (≈130s — TICK_INTERVAL_MS=60_000, time-based detectors race bare-threshold waits; surfaced M2 Step 5a 2026-06-07), SELECT `stuck_signal:idle` row.
- [ ] **Step 2 (retry-loop):** Create session, cycle 5 transitions yielding 4 FLIP_TYPES events on same task_id in 30s window (sleep 5s between transitions). `todo_created` is excluded from FLIP_TYPES (recorder line 60 + retry-loop.ts:29) so naive cycles through `pending` undercount flips; surfaced M2 Step 5a 2026-06-07.
- [ ] **Step 3 (timeout):** Create session, do not send any messages, sleep ≥ threshold + TICK_INTERVAL_MS/1000 (≈130s — tick-interval race, same as Step 1).
- [ ] **Step 4 (error-storm):** Inject 6 `scheduler.job_failed` events via direct masterMessagesDb writes within 60 s.
- [ ] **Step 5:** Each script logs the detected stuck row id to stdout so downstream vcs (vc-16/17/19) can consume it.
- [ ] **Step 6:** Commit: `git add scripts/trial/s4-*.sh && git commit -m "test(trial): 4 stuck-signal triggers [vc-12..15]"`

### Task M0.8: `s5-malformed-json.sh` + spawner stub shim

**Files:**

- Create: `scripts/trial/s5-malformed-json.sh`
- Modify: `server/services/conductor/spawner.ts` (add `CONDUCTOR_LLM_STUB` + `CONDUCTOR_SPAWNER_SPY` env shims; ≤ 25 lines added)

**LOC budget:** 60 lines (script) + 25 lines (shim).

- [ ] **Step 1:** Add to top of `spawner.ts` `spawnTriageSession` body — if `process.env.NODE_ENV !== 'production'`, read `CONDUCTOR_LLM_STUB` and short-circuit SDK call to file contents; spy log with `appendFileSync` if `CONDUCTOR_SPAWNER_SPY` set. Spy line shape: `{"ts":<ms>,"model":"<id>","ctx_hash":"<hash>"}`.
- [ ] **Step 2:** Script: `echo '{ broken' > /tmp/bad-$$.json && export CONDUCTOR_LLM_STUB=/tmp/bad-$$.json && npm run dev:stop && npm run dev:start && sleep 3 && ./scripts/trial/s4-idle.sh && sleep 5 && grep -c conductor.parse_error .claude-code-ui/logs/dev-server.log`. Followed by recovery: `unset CONDUCTOR_LLM_STUB && npm run dev:stop && npm run dev:start && ./scripts/trial/s4-idle.sh && verify triage row exists`.
- [ ] **Step 3:** Commit: `git add server/services/conductor/spawner.ts scripts/trial/s5-malformed-json.sh && git commit -m "test(trial): malformed-JSON failure path + spawner test shims [vc-17,35]"`

### Task M0.9: `s5b-batch-throttle.sh` + hub-agent spy shim

**Files:**

- Create: `scripts/trial/s5b-batch-throttle.sh`
- Modify: `server/services/hub-agent/agent.ts` (≤ 12 lines added for spy)

**LOC budget:** 40 lines (script) + 12 lines (shim).

- [ ] **Step 1:** Add `if (process.env.NODE_ENV !== 'production' && process.env.HUB_AGENT_SPY) appendFileSync(process.env.HUB_AGENT_SPY, JSON.stringify({ts: Date.now(), batch_size: batch.length}) + '\n');` at the top of the hub agent invocation function.
- [ ] **Step 2:** Script: `export HUB_AGENT_SPY=/tmp/hub-spy-$$.log && npm run dev:stop && npm run dev:start && sleep 3`. Loop: 10 × `force-emit-stuck.sh --type=stuck_signal:idle --session_id=$NEW_SID` in 100 ms (`for i in 1..10; do ... & done; wait`). Wait 3 s. Inspect `$HUB_AGENT_SPY`: line count = 1, batch_size = 10. Sleep 1 s. Force-emit one more. Inspect again: line count = 2, second-first ts ≥ 2000 ms.
- [ ] **Step 3:** Commit: `git add server/services/hub-agent/agent.ts scripts/trial/s5b-batch-throttle.sh && git commit -m "test(trial): hub batch-throttle probe + agent spy [vc-36]"`

### Task M0.10: `s0-trigger-todowrite.sh` and `s2-extractor-run.sh`

**Files:**

- Create: `scripts/trial/s0-trigger-todowrite.sh`
- Create: `scripts/trial/s2-extractor-run.sh`

**LOC budget:** 50 lines + 40 lines.

- [ ] **Step 1 (s0):** Use `@anthropic-ai/claude-agent-sdk` to spawn a one-shot session with a prompt that calls TodoWrite with 3 todos. Accept `--mode=create|update` flag; in `update` mode use the existing session and flip todo[0] to `in_progress`. Print the session id.
- [ ] **Step 2 (s2):** POST to the harness extractor invocation endpoint (or call the extractor service function via Node import) for the given `--session $SID`. (Log-grep sub-assertion dropped 2026-06-06 — TICK_RESULT.throttled counter is the authoritative signal.)
- [ ] **Step 3:** Commit: `git add scripts/trial/s0-trigger-todowrite.sh scripts/trial/s2-extractor-run.sh && git commit -m "test(trial): s0 todowrite + s2 extractor helpers [vc-04..08]"`

### Task M0.11: M0 acceptance gate

- [ ] **Step 1:** Run `ls -la scripts/trial/ scripts/trial/common/` — verify all 18 files exist and are executable.
- [ ] **Step 2:** Smoke run: invoke vc-00 + vc-01 + vc-02 + vc-03 in order from a clean DB. All four must report PASS.
- [ ] **Step 3:** No commit needed; gate is observational.

---

## M1: S0–S2 vcs (G1a)

Each task wraps a single vc: trigger via the M0 script, assert via SQL/curl/jq, mark FL row.

### Task M1.1: vc-00 dev server healthy

- [ ] Run `npm run dev:status`; assert `grep -q "status: running"`.
- [ ] Run `curl -sf $BASE/health | jq -e .ok`.
- [ ] `fl_update vc-00 status=approved`.

### Task M1.2: vc-01 login token

- [ ] `TOKEN=$(scripts/trial/common/login.sh)`; assert non-empty + matches JWT regex.
- [ ] `curl -sf -H "Authorization: Bearer $TOKEN" $BASE/api/auth/user | jq -e '.user.username=="test"'`.
- [ ] `fl_update vc-01 status=approved`.

### Task M1.3: vc-02 trial config applied

- [ ] Run `scripts/trial/common/apply-trial-config.sh`.
- [ ] For each of the 12 keys, `curl … /api/settings/knowledge | jq` to verify value matches the spec §2 table.
- [ ] `fl_update vc-02 status=approved`.

### Task M1.4: vc-03 reset protocol

- [ ] Capture `RUN_START`; write 1 row each into 3 tables; run `reset.sh "$RUN_START" --scope=all`.
- [ ] SELECT COUNT(\*) = 0 for each of the listed tables.
- [ ] `fl_update vc-03 status=approved`.

### Task M1.5: vc-04 S0 TodoWrite persistence

- [ ] Run `scripts/trial/s0-trigger-todowrite.sh --mode=create`. Capture `$SID` from stdout.
- [ ] `sqlite3 $DB "SELECT COUNT(*) FROM session_tasks WHERE session_id='$SID' AND source='todowrite' AND created_at >= $RUN_START"` → assert `3`.
- [ ] `fl_update vc-04 status=approved`.

### Task M1.6: vc-05 S0 UPSERT (no row growth)

- [ ] With same `$SID` from vc-04, run `scripts/trial/s0-trigger-todowrite.sh --mode=update --session=$SID`.
- [ ] Assert total count still 3; assert `SELECT status FROM session_tasks WHERE session_id='$SID' AND ordinal=0` = `'in_progress'`.
- [ ] `fl_update vc-05 status=approved`.

### Task M1.7: vc-06 S1 unified query

- [ ] Seed: 1 feature_item via `fl_create + fl_add_criteria`, 1 TodoWrite session (reuse vc-04 SID), 1 scheduler job_run via `sched_new` + `sched_fire`.
- [ ] Call `mcp tasks_query` via the MCP HTTP endpoint with auth.
- [ ] Assert `jq '.tasks | group_by(.source) | length'` = 3 AND each group ≥ 1.
- [ ] `fl_update vc-06 status=approved`.

### Task M1.8: vc-07 S2 extractor flag-off silent

- [ ] Set `extractor.enabled=false` via SQL; restart dev server.
- [ ] Pick a session id with no TodoWrite rows (or create one).
- [ ] Run `scripts/trial/s2-extractor-run.sh --session $SID_NO_TODOS`.
- [ ] Assert `SELECT COUNT(*) FROM session_tasks WHERE session_id='$SID_NO_TODOS' AND created_at >= $RUN_START` = 0.
- [ ] (Log-grep sub-assertion dropped 2026-06-06 — SQL row absence in line above is the authoritative signal. Drift findings: `docs/superpowers/backlog/2026-06-06-event-bus-cross-process-gap.md`.)
- [ ] `fl_update vc-07 status=approved`.

### Task M1.9: vc-08 S2 extractor flag-on + throttle

- [ ] Set `extractor.enabled=true`; restart.
- [ ] Run `scripts/trial/s2-extractor-run.sh --session $SID_NO_TODOS` twice within 30 s.
- [ ] After first: `SELECT COUNT(*) FROM session_tasks WHERE session_id='$SID_NO_TODOS' AND source='archaeology'` ≥ 1.
- [ ] After second: same count (no growth). TICK_RESULT.throttled = 1 (replaces dropped log-grep sub-assertion; drift findings in backlog).
- [ ] `fl_update vc-08 status=approved`.

---

## M2: S3–S4 vcs (G1a + G1b boundary)

### Task M2.1: vc-09 6-source events

- [ ] Run all 6 `s3-emit-*.sh` in series.
- [ ] `sqlite3 $DB "SELECT COUNT(DISTINCT source) FROM events WHERE created_at >= $RUN_START"` = 6.
- [ ] `fl_update vc-09 status=approved`.

### Task M2.2: vc-10 subscribe SDK probe

- [ ] Run `scripts/trial/s3-subscribe-probe.sh`; capture stdout.
- [ ] Assert ≥1 backfill line, exactly 1 live line, 0 lines post-unsubscribe.
- [ ] `fl_update vc-10 status=approved`.

### Task M2.3: vc-11 /api/events auth + filter + pagination

- [ ] Curl with no auth → expect HTTP 401.
- [ ] Curl with auth + `?source=session&limit=10` → expect ≤10 items, all `.source=="session"`.
- [ ] Curl page 2 with cursor of last id from page 1 → expect 0 overlapping ids.
- [ ] `fl_update vc-11 status=approved`.

### Task M2.4: vc-12 idle detector

- [ ] Run `scripts/trial/s4-idle.sh`; capture stuck row id from stdout.
- [ ] Assert row type = `stuck_signal:idle`.
- [ ] Force-emit a `tasks` event for the same session; assert row status updates to `handled` OR a new `clear_signal` row appears within 5s.
- [ ] `fl_update vc-12 status=approved`.

### Task M2.5: vc-13 retry-loop detector

- [ ] Run `scripts/trial/s4-retry-loop.sh`; capture row + task_id.
- [ ] Assert `jq -r .task_id` on `details` matches trigger task_id.
- [ ] `fl_update vc-13 status=approved`.

### Task M2.6: vc-14 timed-out detector

- [ ] Run `scripts/trial/s4-timeout.sh`; capture row.
- [ ] Assert `jq -r .created_at` on `details` matches session `created_at` ±1000 ms.
- [ ] `fl_update vc-14 status=approved`.

### Task M2.7: vc-15 error-storm detector

- [ ] Run `scripts/trial/s4-error-storm.sh`; capture row.
- [ ] Assert `jq -r .failure_count` ≥ 5.
- [ ] `fl_update vc-15 status=approved`.

---

## M3: S5 vcs (G1b)

### Task M3.1: vc-16 stuck → triage E2E

- [ ] Run vc-12 (idle stuck row created); capture row id `$STUCK_ID`.
- [ ] Wait `conductor.debounce_seconds + 10s` = 12 s.
- [ ] `sqlite3 $DB "SELECT json_extract(details,'$.source_signal_id') FROM master_messages WHERE type LIKE 'triage:%' AND created_at >= $RUN_START"` → assert returns `$STUCK_ID`.
- [ ] `fl_update vc-16 status=approved`.

### Task M3.2: vc-17 severity routing

- [ ] Pre-set `CONDUCTOR_SPAWNER_SPY=/tmp/conductor-spy-$$.log`; restart dev server.
- [ ] Run vc-14 (timeout, high severity). Inspect spy: latest line `.model == "claude-opus-4-7"`.
- [ ] Run vc-12 (idle, normal). Inspect spy: latest line `.model == "claude-sonnet-4-6"`.
- [ ] `fl_update vc-17 status=approved`.

### Task M3.3: vc-18 flag-off silence + loop prevention

- [ ] Set `conductor.enabled=false`; restart.
- [ ] Run vc-12. Assert `SELECT COUNT(*) FROM master_messages WHERE type LIKE 'triage:%' AND created_at >= $RUN_START` = 0.
- [ ] Set `conductor.enabled=true`; restart with spy enabled.
- [ ] Force-emit `source='messages',payload.type='triage:investigate'` synthetic event via `force-emit-stuck.sh --triage=high` (this writes a triage row directly, not a stuck signal).
- [ ] Wait 10 s. Assert `grep -c spawn $CONDUCTOR_SPAWNER_SPY` (since RUN_START) = 0.
- [ ] `fl_update vc-18 status=approved`.

### Task M3.4: vc-19 dedup window (blackbox)

- [ ] Run vc-12; wait for first triage; capture `source_pk` from triage details.
- [ ] Call `force-emit-stuck.sh --type=stuck_signal:idle --source_pk=<same>` within 30 s.
- [ ] Wait 12 s. Assert total `triage:*` rows since RUN_START = 1.
- [ ] `fl_update vc-19 status=approved`.

### Task M3.5: vc-35 malformed JSON failure path

- [ ] Run `scripts/trial/s5-malformed-json.sh`.
- [ ] Assert: 0 triage rows during stub phase, ≥1 `conductor.parse_error` log line, ≥1 triage row after unset + retrigger.
- [ ] `fl_update vc-35 status=approved`.

---

## M4: S5b vcs (G2)

### Task M4.1: vc-20 /ws/hub cold-start snapshot

- [ ] Open `/ws/hub` Node WS probe with auth header.
- [ ] Within 2 s, expect frame `{type:"hub.snapshot", ...}`.
- [ ] `fl_update vc-20 status=approved`.

### Task M4.2: vc-21 stuck → hub ranking E2E

- [ ] Run vc-16 (writes triage row); wait 5 s.
- [ ] `sqlite3 $DB "SELECT task_ref FROM conductor_hub_rankings WHERE bucket='hot' AND created_at >= $RUN_START"` → assert ≥1 row. Each `task_ref` MUST be a member of `unifiedTaskService.listAll({})` (i.e. one of `feature_items` / `session_tasks` / `job_runs` — see `server/services/hub-agent/agent.ts:227` `allowedRefs`). **Note**: synthetic `session_id`s emitted by `scripts/trial/common/force-emit-stuck.sh` exist only in `master_messages` and therefore CANNOT appear as `task_ref` (rejected by `validateAgentOutput`). The new-row assertion verifies the E2E pipeline (stuck signal → batch-router → Claude → writeRankingsTx → broadcast); per-session provenance is intentionally not checked. See `docs/superpowers/trial/followup-d1-finding-a-*.md` for full rationale.
- [ ] `fl_update vc-21 status=approved`.

### Task M4.3: vc-22 user-signal whitelist

- [ ] Pick valid task_ref from vc-21.
- [ ] POST `{action:"pin", task_ref:$REF}` → expect 200; verify row in `conductor_hub_user_signals`.
- [ ] POST `{action:"kill", task_ref:$REF}` → expect 400; verify no new row.
- [ ] `fl_update vc-22 status=approved`.

### Task M4.4: vc-36 batch throttle

- [ ] Run `scripts/trial/s5b-batch-throttle.sh`.
- [ ] Assert first burst yields exactly 1 invocation line; second batch invocation ≥ 2000 ms after first.
- [ ] `fl_update vc-36 status=approved`.

---

## M5: S6 vcs (G2)

### Task M5.1: vc-23 /api/inbox/active returns triage

- [ ] Run vc-16.
- [ ] Curl `/api/inbox/active`; assert items contains triage id; unread_count matches items where `is_unread=true`.
- [ ] `fl_update vc-23 status=approved`.

### Task M5.2: vc-24 /ws/inbox snapshot push

- [ ] Open Node WS probe to `/ws/inbox`.
- [ ] Run vc-16. Within 2 s, assert frame `type=inbox.snapshot` with new id.
- [ ] `fl_update vc-24 status=approved`.

### Task M5.3: vc-25 handle endpoint idempotent

- [ ] Pick pending triage row id `$RID` from vc-23.
- [ ] POST handle twice. Both 200 + `new_status=handled`. `SELECT COUNT(*) WHERE id=$RID AND status='handled'` = 1; `handled_at` is a single non-null timestamp (not double-overwritten).
- [ ] `fl_update vc-25 status=approved`.

### Task M5.4: vc-26 mark-seen WS fanout

- [ ] Open 2 Node WS probes to `/ws/inbox` as user `test`.
- [ ] POST `/api/inbox/mark-seen`.
- [ ] Both probes receive `{type:"inbox.unread", unread_count:0}` within 2 s.
- [ ] Also run via agent-browser as 2 tabs; verify badge clears in both within 2 s.
- [ ] `fl_update vc-26 status=approved`.

### Task M5.5: vc-27 row expand displays next_steps

- [ ] Verify selectors `inbox-row` + `inbox-row-expanded` exist via `grep -r "data-testid=\"inbox-row" src/components/inbox/`.
- [ ] agent-browser: login → /inbox → click first row → assert expanded selector visible AND text contains fixture next_step string from vc-16 payload.
- [ ] Click again → assert collapsed.
- [ ] `fl_update vc-27 status=approved`.

### Task M5.6: vc-28 high-severity toast trigger

- [ ] Verify selector `inbox-toast` exists.
- [ ] agent-browser on `/`; force-emit triage with severity=high; assert `[data-testid="inbox-toast"]` visible within 3 s; dismiss.
- [ ] Force-emit triage with severity=low; assert toast remains absent for 5 s.
- [ ] `fl_update vc-28 status=approved`.

---

## M6: Non-functional vcs (G3 — strictly serial after M1–M5)

### Task M6.1: vc-29 regression isolation

- [ ] In main worktree: `cd /Users/dingfei/Sources/claudecodeui && npm run check` → exit 0.
- [ ] In s6 worktree: `npm run check` → exit 0.
- [ ] In s6 worktree: run 3 NL tests under `nl-tests/inbox-*.test.md` via `agent-browser` → all pass.
- [ ] `fl_update vc-29 status=approved`.

### Task M6.2: vc-30 crash recovery

- [ ] `ps -o pid,command | grep "[c]onductor"` → capture pid.
- [ ] `kill -9 <pid>`.
- [ ] Within 5 s: `curl -sf $BASE/api/inbox/active` returns 200.
- [ ] Within 30 s: `ps … | grep -c "[c]onductor"` ≥ 1 OR log file contains `conductor.restart`.
- [ ] If no supervisor is present in the trial build, record a backlog item and downgrade the second clause; do not silently relax.
- [ ] `fl_update vc-30 status=approved` (or `escalated` with backlog ref).

### Task M6.3: vc-31 WS reconnect monotonic

- [ ] Node probe to `/ws/inbox`; record `v1 = snapshot.version`.
- [ ] Force socket close (probe `process.exit()` on SIGUSR1, or simply close + reopen).
- [ ] Wait 30 s; reconnect; record `v2`.
- [ ] Assert `v2 >= v1` AND items overlap or extend v1 (no orphaned ids unless transitioned to handled).
- [ ] `fl_update vc-31 status=approved`.

### Task M6.4: vc-32 DB migration idempotent

- [ ] `npm run dev:stop`; `mv server/database/auth.db /tmp/auth.db.bak.$$`; `npm run dev:start`; wait 5 s.
- [ ] `sqlite3 server/database/auth.db "SELECT name FROM sqlite_master WHERE type='table'"` → assert all 6 expected tables present.
- [ ] Second restart: `npm run dev:stop && npm run dev:start`; `grep -c migration.error .claude-code-ui/logs/dev-server.log` since RUN_START = 0.
- [ ] Restore: `cp /tmp/auth.db.bak.$$ server/database/auth.db && npm run dev:stop && npm run dev:start`.
- [ ] `fl_update vc-32 status=approved`.

### Task M6.5: vc-33 concurrent handle

- [ ] Pick pending `$RID`.
- [ ] `( curl -sf -X POST -H "Authorization: Bearer $TOKEN" $BASE/api/inbox/$RID/handle & curl -sf -X POST -H "Authorization: Bearer $TOKEN" $BASE/api/inbox/$RID/handle & wait )`.
- [ ] Both exit 0 (both 200); `SELECT COUNT(*) WHERE id=$RID AND status='handled'` = 1; single `handled_at`.
- [ ] `fl_update vc-33 status=approved`.

### Task M6.6: vc-34 config default fallback

- [ ] `sqlite3 $DB "DELETE FROM knowledge_config WHERE key LIKE 'conductor.%' OR key LIKE 'conductor_hub.%' OR key LIKE 'stuck_signals.%' OR key LIKE 'extractor.%'"`.
- [ ] `npm run dev:stop && npm run dev:start`; wait 5 s.
- [ ] `force-emit-stuck.sh --type=stuck_signal:idle`.
- [ ] Within 60 s, `SELECT COUNT(*) FROM master_messages WHERE type LIKE 'triage:%' AND created_at >= $RUN_START` ≥ 1 AND `GET /api/inbox/active` exposes it.
- [ ] Restore trial config by re-running `apply-trial-config.sh`.
- [ ] `fl_update vc-34 status=approved`.

---

## M7: Acceptance rollup

- [ ] **Step 1:** `fl_stats` shows all 37 vcs `approved`.
- [ ] **Step 2:** `fl_validate` runs all 37 criteria (this re-asserts each automatically via the harness validation API).
- [ ] **Step 3:** Planner files a Generator/Evaluator completion report via `report_gen`/`report_eval`.
- [ ] **Step 4:** Planner pings the main session with the final FL link.

---

## Self-review

- **Spec coverage:** Each of the 6 source specs' acceptance items is either covered by a trial vc OR explicitly deferred to source-spec PGE (e.g., S5b items 1, 7, 11, 15, 16 which are internal UI/Sidebar contracts). The trial spec §1 hardening rules apply uniformly.
- **Placeholder scan:** None. All asserts are explicit SQL/curl/jq snippets; all triggers are named scripts in M0.
- **Type consistency:** Selector names `inbox-row`, `inbox-row-expanded`, `inbox-toast` match the S6 spec §10 and the existing G7 commit `2eb93170`. Log identifier `conductor.parse_error` matches the spec source documents. (Note: prior reference to `taskExtractor.short_circuit` removed 2026-06-06 — drift found, log-grep sub-assertions dropped; see backlog `2026-06-06-event-bus-cross-process-gap.md`.)
- **Generator boundaries:** G1a = M1+M2 (vc-00..11), G1b = M2.4..M3 (vc-12..19, 35), G2 = M4+M5, G3 = M6. G3 strictly serial via `add_dep`.
- **Pre-dispatch gate:** No Generator starts until Planner pings main session with commit hash + `fl_stats` + dispatch payload, per user constraint.
