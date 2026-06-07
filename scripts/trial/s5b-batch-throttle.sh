#!/usr/bin/env sh
# WARNING: runs `npm run dev:stop && dev:start`; MUST be invoked from an external shell (see spec §3 external-shell caveat).
# vc-36: hub batch-throttle. 10 stuck signals in <100ms then 1 more after 1s.
#
# Timing notes (post-followup-d1-finding-f):
#   - sleep 15 (was 4) after the 11th force-emit gives the second batch room to
#     complete a full Claude round-trip. The hub batch-router uses
#     merge_window=4s + min_gap=2s; the Claude API call itself routinely takes
#     5–10s. sleep 4 was unreachable for the second batch and produced false
#     burst2_lines=0.
#   - `force-emit-stuck.sh` now auto-bridges to /api/_debug/events:emit
#     (finding (b)), closing the cross-process event-bus gap. The events
#     emitted here reach the in-process batch-router subscriber for real.
#   - The gap_ms calculation now emits "N/A" when either timestamp is missing
#     instead of underflowing to a negative-billion value.
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
trap 'rm -f "$SPY"; scripts/trial/common/reset.sh "$RUN_START" --scope=s5b' EXIT
SPY=$(mktemp -t hub-spy-XXXXXX.log)
echo "spy=$SPY; restarting dev server with HUB_AGENT_SPY=…"
npm run dev:stop >/dev/null 2>&1
HUB_AGENT_SPY="$SPY" npm run dev:start >/dev/null 2>&1
sleep 3
# Burst 1: 10 force-emit in parallel (within 100ms)
for i in 1 2 3 4 5 6 7 8 9 10; do
  scripts/trial/common/force-emit-stuck.sh --type=stuck_signal:idle --session_id="trial-hub-$i" &
done
wait
sleep 3
LINES1=$(wc -l < "$SPY" | tr -d ' ')
T1=$(head -1 "$SPY" | jq -r .ts 2>/dev/null || echo 0)
sleep 1
scripts/trial/common/force-emit-stuck.sh --type=stuck_signal:idle --session_id="trial-hub-11"
# 15s covers merge_window(4) + min_gap(2) + Claude round-trip (~5–10s).
# See header timing notes for why this was bumped from 4s.
sleep 15
LINES2=$(wc -l < "$SPY" | tr -d ' ')
T2=$(sed -n '2p' "$SPY" | jq -r .ts 2>/dev/null || echo 0)
# Defensive arithmetic: shell `$((...))` underflow can produce nonsense
# negative-billion values when T2 is missing (e.g. burst2 never landed).
# Surface that case explicitly as N/A so verdict markdown carries an
# interpretable signal rather than a misleading number.
if [ "${T1:-0}" -gt 0 ] && [ "${T2:-0}" -gt 0 ]; then
  GAP=$((T2 - T1))
else
  GAP="N/A"
fi
echo "burst1_lines=$LINES1 burst2_lines=$LINES2 gap_ms=$GAP"
