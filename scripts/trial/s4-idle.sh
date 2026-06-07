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
echo "session=$SID seeded; waiting 70s for idle detector…"
sleep 70
ROW=$(sqlite3 "$DB" "SELECT id FROM master_messages WHERE type='stuck_signal:idle' AND from_session_id='$SID' AND created_at >= datetime($RUN_START/1000,'unixepoch') LIMIT 1;")
[ -n "$ROW" ] || { echo "stuck_signal:idle NOT emitted for $SID" >&2; exit 1; }
printf 'STUCK_ID=%s SID=%s\n' "$ROW" "$SID"
