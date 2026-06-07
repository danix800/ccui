#!/usr/bin/env sh
# vc-13: retry-loop detector. 5-iter cycle producing 4 FLIP_TYPES events on one
# task_id within ~25s (k=3 threshold, +1 margin).
#
# Cycle rationale (prod-faithful diff per todo-write-recorder.ts:143):
#   iter | $s          | prior       | event_type        | counts as flip?
#   -----|-------------|-------------|-------------------|-----------------
#    1   | pending     | (undef)     | todo_created      | no  (first call)
#    2   | in_progress | pending     | todo_in_progress  | yes
#    3   | completed   | in_progress | todo_completed    | yes
#    4   | in_progress | completed   | todo_in_progress  | yes
#    5   | completed   | in_progress | todo_completed    | yes
# FLIP_TYPES (retry-loop.ts:29) = {todo_in_progress, todo_completed, todo_abandoned}
# excludes todo_created — pending re-entries would NOT count, so we don't
# re-introduce pending after iter 1.
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
trap 'scripts/trial/common/reset.sh "$RUN_START" --scope=s4' EXIT
SID="trial-rl-$(node -e 'process.stdout.write(Date.now().toString(36))')"
PROJ=$(pwd)
# Constant task_id across all flips — matches the stableId formula
# (sha1("$SID|0|rl")) from session-tasks.ts:stableId(). Detector keys flip
# bucket by payload.task_id (retry-loop.ts), so this MUST stay constant.
TID=$(SID=$SID node -e "const c=require('crypto');process.stdout.write(c.createHash('sha1').update(process.env.SID+'|0|rl').digest('hex').slice(0,24))")
PRIOR=""
for s in pending in_progress completed in_progress completed; do
  # Production renamed upsertFromTodoWrite -> upsertFrame (object args + frame_id);
  # constant frame_id is intentional — same (session_id, ordinal, content) stableId
  # across calls so the detector sees a single task_id flipping status.
  npx tsx -e "
import {sessionTasksDb} from './server/database/session-tasks.ts';
sessionTasksDb.upsertFrame({session_id:'$SID',project_path:'$PROJ',frame_id:'trial-rl-frame',items:[{ordinal:0,content:'rl',status:'$s'}]});
"
  # Cross-process bridge: upsertFrame doesn't emit. Mirror production
  # eventTypeForNewStatus (todo-write-recorder.ts:55) — first call (no prior)
  # always emits todo_created; subsequent mapped by new status.
  if [ -z "$PRIOR" ]; then
    EVT=todo_created
  elif [ "$s" = "in_progress" ]; then
    EVT=todo_in_progress
  elif [ "$s" = "completed" ]; then
    EVT=todo_completed
  else
    EVT=todo_created
  fi
  FROM=${PRIOR:-null}
  BODY=$(SID=$SID PROJ=$PROJ TID=$TID EVT=$EVT FROM=$FROM TO=$s node -e "process.stdout.write(JSON.stringify({source:'tasks',event_type:process.env.EVT,session_id:process.env.SID,project_path:process.env.PROJ,source_pk:process.env.TID,payload:{task_id:process.env.TID,content:'rl',from_status:process.env.FROM==='null'?null:process.env.FROM,to_status:process.env.TO}}))")
  curl -sf -X POST "$BASE/api/_debug/events:emit" -H 'Content-Type: application/json' -d "$BODY" >/dev/null
  PRIOR=$s
  sleep 5
done
sleep 5
ROW=$(sqlite3 "$DB" "SELECT id||'|'||json_extract(details,'\$.task_id') FROM master_messages WHERE type='stuck_signal:retry_loop' AND from_session_id='$SID' AND created_at >= datetime($RUN_START/1000,'unixepoch') LIMIT 1;")
[ -n "$ROW" ] || { echo "stuck_signal:retry_loop NOT emitted for $SID" >&2; exit 1; }
printf 'STUCK_ROW=%s SID=%s\n' "$ROW" "$SID"
