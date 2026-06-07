#!/usr/bin/env sh
# vc-13: retry-loop detector. 4 status flips on one task_id within 30s.
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
trap 'scripts/trial/common/reset.sh "$RUN_START" --scope=s4' EXIT
SID="trial-rl-$(node -e 'process.stdout.write(Date.now().toString(36))')"
PROJ=$(pwd)
for s in pending in_progress pending in_progress; do
  # Production renamed upsertFromTodoWrite -> upsertFrame (object args + frame_id);
  # constant frame_id is intentional — same (session_id, ordinal, content) stableId
  # across calls so the detector sees a single task_id flipping status.
  npx tsx -e "
import {sessionTasksDb} from './server/database/session-tasks.ts';
sessionTasksDb.upsertFrame({session_id:'$SID',project_path:'$PROJ',frame_id:'trial-rl-frame',items:[{ordinal:0,content:'rl',status:'$s'}]});
"
  sleep 5
done
sleep 5
ROW=$(sqlite3 "$DB" "SELECT id||'|'||json_extract(details,'\$.task_id') FROM master_messages WHERE type='stuck_signal:retry_loop' AND from_session_id='$SID' AND created_at >= datetime($RUN_START/1000,'unixepoch') LIMIT 1;")
[ -n "$ROW" ] || { echo "stuck_signal:retry_loop NOT emitted for $SID" >&2; exit 1; }
printf 'STUCK_ROW=%s SID=%s\n' "$ROW" "$SID"
