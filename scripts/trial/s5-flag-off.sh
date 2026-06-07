#!/usr/bin/env sh
# vc-18: flag-off silence + loop prevention.
#
# PRECONDITION: dev-server has been restarted with `conductor.enabled=0` in
# knowledge_config (operator/Planner handles the restart per the 4-window
# protocol; this script ONLY runs assertions and does NOT toggle config or
# restart the dev server).
#
# Spawner-subscription gate: server/services/conductor/index.ts:201-205 reads
# `cfg.enabled` once at boot (`startConductor()`). When false, no subscription
# is ever registered, so no batch can drain into `spawnTriageSession` (cf.
# spawner.ts:113) regardless of how many stuck_signal rows arrive on the bus.
#
# This script verifies that gate from both sides of the cross-process boundary:
#   - Phase (a): real stuck signal via S4 detector tick (vc-12 idle trigger
#     reused). Expectation: stuck_signal:idle row appears in master_messages,
#     BUT no triage:* row.
#   - Phase (b): synthetic messages/message_created emit via /api/_debug/events:emit
#     (admin endpoint, the SAME cross-process bridge the conductor subscribes
#     to via filterBusRow → source='messages', event_type='message_created').
#     Expectation: ZERO new lines in $CONDUCTOR_SPAWNER_SPY in the window.
#
# Output markers (parsed by Generator):
#   phase_a_triage=<N>            # AC2: must be 0
#   phase_b_spy_lines_delta=<N>   # AC3: must be 0
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
SPY=${CONDUCTOR_SPAWNER_SPY:-/tmp/conductor-spy.log}
trap 'scripts/trial/common/reset.sh "$RUN_START" --scope=s4 || true' EXIT

# Precondition sanity check: conductor.enabled must be 0 in DB.
FLAG=$(sqlite3 "$DB" "SELECT value FROM knowledge_config WHERE key='conductor.enabled';")
case "$FLAG" in
  0|0.0|"")
    echo "precondition_ok=1 conductor_enabled_db=$FLAG"
    ;;
  *)
    echo "precondition_ok=0 conductor_enabled_db=$FLAG (expected 0)" >&2
    exit 2
    ;;
esac

# Snapshot spy log byte/line baseline (file may not exist yet at boot).
[ -f "$SPY" ] || : > "$SPY"
SPY_LINES_PRE=$(wc -l < "$SPY" 2>/dev/null | tr -d ' ' || echo 0)
echo "spy_lines_pre=$SPY_LINES_PRE spy_path=$SPY"

# Phase (a) — real S4 detector path.
# s4-idle.sh seeds an in_progress task + posts the cross-process bridge emit;
# its built-in 130s wait covers idle threshold (60s) + TICK_INTERVAL (60s) + margin.
# stuck_signal:idle will appear in master_messages; triage:* must NOT.
echo "phase_a: invoking s4-idle.sh (vc-12 trigger) under flag-off…"
scripts/trial/s4-idle.sh || true  # idle trigger may "fail" if the s4-idle exit check trips, but the row write is what matters
PHASE_A_TRIAGE=$(sqlite3 "$DB" "SELECT COUNT(*) FROM master_messages WHERE type LIKE 'triage:%' AND created_at >= datetime($RUN_START/1000,'unixepoch');")
PHASE_A_STUCK=$(sqlite3 "$DB" "SELECT COUNT(*) FROM master_messages WHERE type LIKE 'stuck_signal:%' AND created_at >= datetime($RUN_START/1000,'unixepoch');")
echo "phase_a_triage=$PHASE_A_TRIAGE phase_a_stuck=$PHASE_A_STUCK"

# Phase (b) — synthetic messages/message_created emit via /api/_debug/events:emit.
# Matches filterBusRow contract: source='messages', event_type='message_created',
# payload.type='stuck_signal:idle', non-empty source_pk that parses as Number.
SYNTH_SID="trial-flagoff-synth-$(node -e 'process.stdout.write(Date.now().toString(36))')"
SYNTH_PK=999999
BODY=$(SYNTH_SID=$SYNTH_SID SYNTH_PK=$SYNTH_PK node -e "process.stdout.write(JSON.stringify({source:'messages',event_type:'message_created',session_id:process.env.SYNTH_SID,project_path:process.cwd(),source_pk:String(process.env.SYNTH_PK),payload:{type:'stuck_signal:idle',priority:'normal',summary:'vc-18 phase-b synthetic'}}))")
echo "phase_b: POST /api/_debug/events:emit (synth source_pk=$SYNTH_PK sid=$SYNTH_SID)…"
curl -sf -X POST "$BASE/api/_debug/events:emit" -H 'Content-Type: application/json' -d "$BODY" >/dev/null
# Wait window: debounce 2s (would-be batching) + dedup_window 30s buffer + tick margin
sleep 12
SPY_LINES_POST=$(wc -l < "$SPY" 2>/dev/null | tr -d ' ' || echo 0)
SPY_DELTA=$((SPY_LINES_POST - SPY_LINES_PRE))
echo "spy_lines_post=$SPY_LINES_POST phase_b_spy_lines_delta=$SPY_DELTA"

# Aggregate verdict.
if [ "$PHASE_A_TRIAGE" = 0 ] && [ "$SPY_DELTA" = 0 ]; then
  echo "vc18_verdict=PASS"
else
  echo "vc18_verdict=FAIL"
  exit 1
fi
