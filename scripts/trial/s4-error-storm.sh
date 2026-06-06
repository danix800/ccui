#!/usr/bin/env sh
# vc-15: error_storm detector. Inject 6 scheduler.job_failed events within 60s.
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
trap 'scripts/trial/common/reset.sh "$RUN_START" --scope=s4' EXIT
SID="trial-es-$(node -e 'process.stdout.write(Date.now().toString(36))')"
PROJ=$(pwd)
for i in 1 2 3 4 5 6; do
  npx tsx -e "
import {emitEvent} from './server/services/event-bus/emit.ts';
emitEvent({source:'scheduler',event_type:'job_failed',session_id:'$SID',project_path:'$PROJ',source_pk:'es-$i-'+Date.now(),payload:{trial:true,attempt:$i,error:'synthetic'}});
"
  sleep 1
done
sleep 5
ROW=$(sqlite3 "$DB" "SELECT id||'|'||json_extract(details,'\$.failure_count') FROM master_messages WHERE type='stuck_signal:error_storm' AND from_session_id='$SID' AND created_at >= datetime($RUN_START/1000,'unixepoch') LIMIT 1;")
[ -n "$ROW" ] || { echo "stuck_signal:error_storm NOT emitted for $SID" >&2; exit 1; }
printf 'STUCK_ROW=%s SID=%s\n' "$ROW" "$SID"
