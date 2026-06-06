#!/usr/bin/env sh
# WARNING: runs `npm run dev:stop && dev:start`; MUST be invoked from an external shell (see spec §3 external-shell caveat).
# vc-36: hub batch-throttle. 10 stuck signals in <100ms then 1 more after 1s.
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
sleep 4
LINES2=$(wc -l < "$SPY" | tr -d ' ')
T2=$(sed -n '2p' "$SPY" | jq -r .ts 2>/dev/null || echo 0)
GAP=$((T2 - T1))
echo "burst1_lines=$LINES1 burst2_lines=$LINES2 gap_ms=$GAP"
