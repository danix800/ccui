#!/usr/bin/env sh
# vc-09 (1/6): touch S3 'harness' event source.
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
trap 'scripts/trial/common/reset.sh "$RUN_START" --scope=s3' EXIT
npx tsx -e "import {emitEvent} from './server/services/event-bus/emit.ts';emitEvent({source:'harness',event_type:'fl_create',session_id:'trial',project_path:process.cwd(),source_pk:String(Date.now()),payload:{trial:true}});"
sleep 0.5
N=$(sqlite3 "$DB" "SELECT COUNT(*) FROM events WHERE source='harness' AND created_at >= $RUN_START;")
[ "$N" -ge 1 ] || { echo "harness event missing" >&2; exit 1; }
echo "harness OK ($N row)"
