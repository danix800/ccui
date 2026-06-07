#!/usr/bin/env sh
# vc-18: flag-off silence + loop prevention.
# Spec ref: docs/superpowers/specs/2026-06-06-conductor-trial-test-plan.md:225-228
#
# The spec mandates TWO distinct config windows (operator/Planner restarts
# between them per the 4-window protocol). This script supports either phase
# via --phase=a|b and enforces the corresponding precondition on
# `knowledge_config.conductor.enabled` before asserting:
#
#   --phase=a (flag-OFF window)
#     PRECONDITION: dev-server restarted with conductor.enabled=0.
#     Trigger: vc-12 idle path via scripts/trial/s4-idle.sh.
#     Assert (AC2): 0 rows in master_messages where type LIKE 'triage:%' AND
#       created_at >= RUN_START. Stuck-signal row may exist (detector runs
#       even when subscriber is unregistered); what matters is the absence of
#       any triage:* row, because server/services/conductor/index.ts:201-205
#       skips subscribe() when cfg.enabled=false → no spawnTriageSession can fire.
#
#   --phase=b (flag-ON window, loop prevention)
#     PRECONDITION: dev-server restarted with conductor.enabled=1.
#     Trigger: synthetic messages/message_created emit via /api/_debug/events:emit
#       with payload.type='triage:investigate' (mimics a conductor-emitted
#       triage row arriving on the bus). The subscriber IS registered this
#       window — what prevents a spawn is filterBusRow at
#       server/services/conductor/index.ts:73 (`if
#       (!payload.type.startsWith('stuck_signal:')) return null;`).
#       This is the *real* loop-prevention assertion; running phase-b under
#       flag-off would be tautological (no subscriber, no spawn ever).
#     Assert (AC3): 0 new lines in $CONDUCTOR_SPAWNER_SPY across the window.
#
# Output markers (parsed by Generator):
#   phase_a_triage=<N>            # AC2 (phase a): must be 0
#   phase_b_spy_lines_delta=<N>   # AC3 (phase b): must be 0
#   vc18_<phase>_verdict=PASS|FAIL
set -eu
PHASE=""
for arg in "$@"; do
  case "$arg" in
    --phase=a|--phase=b) PHASE=${arg#--phase=} ;;
    *) printf 'unknown arg: %s (expected --phase=a or --phase=b)\n' "$arg" >&2; exit 2 ;;
  esac
done
[ -n "$PHASE" ] || { echo "missing --phase=a|b" >&2; exit 2; }

RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
SPY=${CONDUCTOR_SPAWNER_SPY:-/tmp/conductor-spy.log}
trap 'scripts/trial/common/reset.sh "$RUN_START" --scope=s4 || true' EXIT

FLAG=$(sqlite3 "$DB" "SELECT value FROM knowledge_config WHERE key='conductor.enabled';")

if [ "$PHASE" = a ]; then
  # ── phase (a): flag-OFF ────────────────────────────────────────────────
  case "$FLAG" in
    0|0.0|"")
      echo "precondition_ok=1 phase=a conductor_enabled_db=$FLAG"
      ;;
    *)
      echo "precondition_ok=0 phase=a conductor_enabled_db=$FLAG (expected 0)" >&2
      exit 2
      ;;
  esac

  echo "phase_a: invoking s4-idle.sh (vc-12 trigger) under flag-off…"
  scripts/trial/s4-idle.sh || true
  PHASE_A_TRIAGE=$(sqlite3 "$DB" "SELECT COUNT(*) FROM master_messages WHERE type LIKE 'triage:%' AND created_at >= datetime($RUN_START/1000,'unixepoch');")
  PHASE_A_STUCK=$(sqlite3 "$DB" "SELECT COUNT(*) FROM master_messages WHERE type LIKE 'stuck_signal:%' AND created_at >= datetime($RUN_START/1000,'unixepoch');")
  echo "phase_a_triage=$PHASE_A_TRIAGE phase_a_stuck_residue=$PHASE_A_STUCK"
  if [ "$PHASE_A_TRIAGE" = 0 ]; then
    echo "vc18_a_verdict=PASS"
  else
    echo "vc18_a_verdict=FAIL"
    exit 1
  fi
else
  # ── phase (b): flag-ON, loop prevention ────────────────────────────────
  case "$FLAG" in
    1|1.0)
      echo "precondition_ok=1 phase=b conductor_enabled_db=$FLAG"
      ;;
    *)
      echo "precondition_ok=0 phase=b conductor_enabled_db=$FLAG (expected 1)" >&2
      exit 2
      ;;
  esac

  [ -f "$SPY" ] || : > "$SPY"
  SPY_LINES_PRE=$(wc -l < "$SPY" 2>/dev/null | tr -d ' ' || echo 0)
  SPY_BYTES_PRE=$(stat -f%z "$SPY" 2>/dev/null || stat -c%s "$SPY" 2>/dev/null || echo 0)
  echo "spy_lines_pre=$SPY_LINES_PRE spy_bytes_pre=$SPY_BYTES_PRE spy_path=$SPY"

  # Synthetic triage:investigate emission. payload.type IS the discriminant
  # filterBusRow:73 rejects on — proves loop-prevention without any side effects
  # (no triage row written, only a transient event on the bus).
  SYNTH_SID="trial-loop-prev-synth-$(node -e 'process.stdout.write(Date.now().toString(36))')"
  SYNTH_PK=$(node -e 'process.stdout.write(String(Date.now()))')
  BODY=$(SYNTH_SID=$SYNTH_SID SYNTH_PK=$SYNTH_PK node -e "process.stdout.write(JSON.stringify({source:'messages',event_type:'message_created',session_id:process.env.SYNTH_SID,project_path:process.cwd(),source_pk:String(process.env.SYNTH_PK),payload:{type:'triage:investigate',priority:'normal',summary:'vc-18 phase-b loop-prev synthetic'}}))")
  echo "phase_b: POST /api/_debug/events:emit (synth payload.type=triage:investigate source_pk=$SYNTH_PK sid=$SYNTH_SID)…"
  curl -sf -X POST "$BASE/api/_debug/events:emit" -H 'Content-Type: application/json' -d "$BODY" >/dev/null
  # Wait window: debounce_seconds=2 (would-be batching) + dedup_window 30s buffer + tick margin
  sleep 12
  SPY_LINES_POST=$(wc -l < "$SPY" 2>/dev/null | tr -d ' ' || echo 0)
  SPY_BYTES_POST=$(stat -f%z "$SPY" 2>/dev/null || stat -c%s "$SPY" 2>/dev/null || echo 0)
  SPY_DELTA=$((SPY_LINES_POST - SPY_LINES_PRE))
  echo "spy_lines_post=$SPY_LINES_POST spy_bytes_post=$SPY_BYTES_POST phase_b_spy_lines_delta=$SPY_DELTA"
  if [ "$SPY_DELTA" = 0 ]; then
    echo "vc18_b_verdict=PASS"
  else
    echo "vc18_b_verdict=FAIL"
    exit 1
  fi
fi
