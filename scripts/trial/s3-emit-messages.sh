#!/usr/bin/env sh
# vc-09 (4/6): touch S3 'messages' event source.
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
trap 'scripts/trial/common/reset.sh "$RUN_START" --scope=s3' EXIT
npx tsx -e "import {emitEvent} from './server/services/event-bus/emit.ts';emitEvent({source:'messages',event_type:'message_created',session_id:'trial',project_path:process.cwd(),source_pk:String(Date.now()),payload:{trial:true,type:'chat'}});"
sleep 0.5
N=$(sqlite3 "$DB" "SELECT COUNT(*) FROM events WHERE source='messages' AND created_at >= $RUN_START;")
[ "$N" -ge 1 ] || { echo "messages event missing" >&2; exit 1; }
echo "messages OK ($N row)"
