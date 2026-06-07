#!/usr/bin/env sh
# vc-14: timed_out detector. Long-running session, no completion, 70s wait.
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
trap 'scripts/trial/common/reset.sh "$RUN_START" --scope=s4' EXIT
SID="trial-to-$(node -e 'process.stdout.write(Date.now().toString(36))')"
PROJ=$(pwd)
# Mark session as started; never finish.
# Cross-process bridge: POST to dev-server so the in-process timeout detector
# sees the session_created event (sibling tsx emit wouldn't reach it).
# Production literal is 'session_created' — see server/services/session-events.ts:47
# and server/services/stuck-signals/timed-out.ts:27 (the only event_type that
# arms the timeout state machine).
BODY=$(SID=$SID PROJ=$PROJ node -e "process.stdout.write(JSON.stringify({source:'session',event_type:'session_created',session_id:process.env.SID,project_path:process.env.PROJ,source_pk:process.env.SID,payload:{started_at:new Date().toISOString()}}))")
curl -sf -X POST "$BASE/api/_debug/events:emit" -H 'Content-Type: application/json' -d "$BODY" >/dev/null
echo "session=$SID started; waiting 130s (timeout 60s + TICK_INTERVAL 60s + 10s margin)…"
sleep 130
ROW=$(sqlite3 "$DB" "SELECT id FROM master_messages WHERE type='stuck_signal:timed_out' AND from_session_id='$SID' AND created_at >= datetime($RUN_START/1000,'unixepoch') LIMIT 1;")
[ -n "$ROW" ] || { echo "stuck_signal:timed_out NOT emitted for $SID" >&2; exit 1; }
printf 'STUCK_ID=%s SID=%s\n' "$ROW" "$SID"
