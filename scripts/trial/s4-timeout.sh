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
npx tsx -e "
import {emitEvent} from './server/services/event-bus/emit.ts';
emitEvent({source:'session',event_type:'session_started',session_id:'$SID',project_path:'$PROJ',source_pk:'$SID',payload:{started_at:new Date().toISOString()}});
"
echo "session=$SID started; waiting 70s for timeout detector…"
sleep 70
ROW=$(sqlite3 "$DB" "SELECT id FROM master_messages WHERE type='stuck_signal:timed_out' AND from_session_id='$SID' AND created_at >= datetime($RUN_START/1000,'unixepoch') LIMIT 1;")
[ -n "$ROW" ] || { echo "stuck_signal:timed_out NOT emitted for $SID" >&2; exit 1; }
printf 'STUCK_ID=%s SID=%s\n' "$ROW" "$SID"
