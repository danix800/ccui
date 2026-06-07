#!/usr/bin/env sh
# WARNING: runs `npm run dev:stop && dev:start`; MUST be invoked from an external shell
# (see spec §3 external-shell caveat). Source `.env.trial` first so CONDUCTOR_SPAWNER_SPY
# (and any other vc-17/vc-18-related env vars) survive the two internal restarts.
#
# vc-35: malformed JSON via CONDUCTOR_LLM_STUB. Verifies the subscriber survives
# the parse error (stub phase) AND that recovery to a clean stub-unset boot
# produces a real triage spawn (recovery phase).
#
# Two distinct fixture-time sessions are seeded inline (NOT via scripts/trial/s4-idle.sh
# subshell) because s4-idle.sh's EXIT trap calls reset.sh --scope=s4 which DELETEs
# master_messages rows >= s4-idle's RUN_START. That trap is harmless for negative-output
# assertions (e.g. vc-12 / vc-18 phase-a) but it wipes the very triage row this script
# wants to count for the recovery phase (cf. trial-runs/vc-35-*.md Finding F:
# triage_id=22 written at 06:30:40 was deleted by s4-idle's trap at ~06:30:46 in the
# original run). Inlining the seeding keeps the parent's s5-scope EXIT trap (above)
# as the only cleanup actor — parent owns RUN_START and the full row lifecycle.
#
# Production guarantee verified (M2-tail fl-4f6fccee9d53-2): server.log:17171 confirmed
# the recovery spawn produced `conductor: triage row written triage_id=22 …` for the
# recovery session under the prior, buggy fixture. The patched fixture below isolates
# that production behavior from the trap-wipe artifact.
#
# Output markers (parsed by Generator):
#   stubbed_triage=<N>          # AC2: must be 0 (spawn returned null payload — skipped write)
#   parse_error_lines=<N>       # AC3: must be ≥ 1 (canonical grep:
#                               # `conductor.parser.*JSON.parse failed|conductor.spawner.stub`)
#   post_recover_triage=<N>     # AC4: must be ≥ 1
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
STUB=""
trap 'rm -f "$STUB"; scripts/trial/common/reset.sh "$RUN_START" --scope=s5' EXIT

# Inline seeder shared by both phases: writes one in_progress session_tasks row +
# emits one cross-process bridge event via /api/_debug/events:emit (admin endpoint).
# Args: $1 = label (used in content + frame_id + SID prefix), $2 = SID variable name to set
seed_idle_session() {
  _label=$1
  _sid_var=$2
  _sid="trial-${_label}-$(node -e 'process.stdout.write(Date.now().toString(36))')"
  _proj=$(pwd)
  # Production matches stableId formula in server/database/session-tasks.ts (sha1("$sid|0|$content").slice(0,24))
  _tid=$(SID=$_sid LBL=$_label node -e "const c=require('crypto');process.stdout.write(c.createHash('sha1').update(process.env.SID+'|0|trial '+process.env.LBL).digest('hex').slice(0,24))")
  # 1. DB write — session_tasks UPSERT mirroring S0 ingestion (sessionTasksDb.upsertFrame)
  SID=$_sid PROJ=$_proj LBL=$_label npx tsx -e "
import {sessionTasksDb} from './server/database/session-tasks.ts';
sessionTasksDb.upsertFrame({session_id:process.env.SID,project_path:process.env.PROJ,frame_id:'trial-'+process.env.LBL+'-frame',items:[{ordinal:0,content:'trial '+process.env.LBL,status:'in_progress'}]});
"
  # 2. Cross-process bus bridge — POST to /api/_debug/events:emit so idle detector
  # (idle.ts:56) observes the todo_in_progress event on the in-process bus. Subprocess
  # `npx tsx -e 'emitEvent(...)'` would NOT reach the in-server detector (see
  # docs/superpowers/backlog/2026-06-06-event-bus-cross-process-gap.md).
  _body=$(SID=$_sid PROJ=$_proj TID=$_tid LBL=$_label node -e "process.stdout.write(JSON.stringify({source:'tasks',event_type:'todo_in_progress',session_id:process.env.SID,project_path:process.env.PROJ,source_pk:process.env.TID,payload:{task_id:process.env.TID,content:'trial '+process.env.LBL,from_status:null,to_status:'in_progress'}}))")
  curl -sf -X POST "$BASE/api/_debug/events:emit" -H 'Content-Type: application/json' -d "$_body" >/dev/null
  eval "$_sid_var=\$_sid"
  echo "seeded label=$_label sid=$_sid"
}

# ── Stub phase ─────────────────────────────────────────────────────────────
STUB=$(mktemp -t conductor-stub-XXXXXX.json)
printf '{ broken' > "$STUB"
echo "stub=$STUB; restarting dev server with CONDUCTOR_LLM_STUB=…"
npm run dev:stop >/dev/null 2>&1
CONDUCTOR_LLM_STUB="$STUB" npm run dev:start >/dev/null 2>&1
sleep 3
seed_idle_session stub SID_STUB
# Wait window: idle threshold 60s + TICK_INTERVAL 60s + 10s margin (per Sprint 5a Finding A)
sleep 130
# Brief settle for the spawner attempt + parse-failure log to flush
sleep 5
TRIAGE_CNT=$(sqlite3 "$DB" "SELECT COUNT(*) FROM master_messages WHERE type LIKE 'triage:%' AND created_at >= datetime($RUN_START/1000,'unixepoch');")
# Canonical grep pattern per Planner correction this cycle: real log uses
# `[parser] conductor.parser: JSON.parse failed err=…` (not `conductor.parse_error`).
# Also accept `conductor.spawner.stub` (covers stub_activated + stub_read_failed).
PARSE_ERR=$(grep -cE 'conductor\.parser.*JSON\.parse failed|conductor\.spawner\.stub' .claude-code-ui/server.log 2>/dev/null || echo 0)
echo "stubbed_triage=$TRIAGE_CNT parse_error_lines=$PARSE_ERR"

# ── Recovery phase ─────────────────────────────────────────────────────────
npm run dev:stop >/dev/null 2>&1
unset CONDUCTOR_LLM_STUB
npm run dev:start >/dev/null 2>&1
sleep 3
seed_idle_session recovery SID_RECOVERY
# Same 130s wait for the idle tick; +12s for debounce(2s) + real LLM call + write
sleep 130
sleep 12
TRIAGE_POST=$(sqlite3 "$DB" "SELECT COUNT(*) FROM master_messages WHERE type LIKE 'triage:%' AND created_at >= datetime($RUN_START/1000,'unixepoch');")
echo "post_recover_triage=$TRIAGE_POST"
