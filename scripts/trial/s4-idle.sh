#!/usr/bin/env sh
# vc-12: idle detector. Create session, mark 1 todo in_progress, wait 70s, check stuck_signal:idle row.
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
trap 'scripts/trial/common/reset.sh "$RUN_START" --scope=s4' EXIT
SID="trial-idle-$(node -e 'process.stdout.write(Date.now().toString(36))')"
PROJ=$(pwd)
# Seed: 1 in_progress task via session_tasks UPSERT (S0 ingestion path mirror).
# Production renamed upsertFromTodoWrite -> upsertFrame (object args + frame_id);
# matches the pattern already used in s0-trigger-todowrite.sh.
npx tsx -e "
import {sessionTasksDb} from './server/database/session-tasks.ts';
sessionTasksDb.upsertFrame({session_id:'$SID',project_path:'$PROJ',frame_id:'trial-idle-frame',items:[{ordinal:0,content:'trial idle',status:'in_progress'}]});
"
# Cross-process bridge: upsertFrame is a pure DB write — it does NOT emit on
# the in-process event bus. Production emits via todo-write-recorder.ts:144
# (message-loop tap). The idle detector (idle.ts:56) ONLY reads tasks events
# from the bus, so we POST one synthetic todo_in_progress event whose
# payload.task_id matches the stableId formula (sha1("$SID|0|trial idle"))
# from session-tasks.ts:stableId().
TID=$(SID=$SID node -e "const c=require('crypto');process.stdout.write(c.createHash('sha1').update(process.env.SID+'|0|trial idle').digest('hex').slice(0,24))")
BODY=$(SID=$SID PROJ=$PROJ TID=$TID node -e "process.stdout.write(JSON.stringify({source:'tasks',event_type:'todo_in_progress',session_id:process.env.SID,project_path:process.env.PROJ,source_pk:process.env.TID,payload:{task_id:process.env.TID,content:'trial idle',from_status:null,to_status:'in_progress'}}))")
curl -sf -X POST "$BASE/api/_debug/events:emit" -H 'Content-Type: application/json' -d "$BODY" >/dev/null
echo "session=$SID seeded; waiting 130s (idle threshold 60s + TICK_INTERVAL 60s + 10s margin)…"
sleep 130
ROW=$(sqlite3 "$DB" "SELECT id FROM master_messages WHERE type='stuck_signal:idle' AND from_session_id='$SID' AND created_at >= datetime($RUN_START/1000,'unixepoch') LIMIT 1;")
[ -n "$ROW" ] || { echo "stuck_signal:idle NOT emitted for $SID" >&2; exit 1; }
printf 'STUCK_ID=%s SID=%s\n' "$ROW" "$SID"
