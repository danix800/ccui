#!/usr/bin/env sh
# vc-09 (6/6): touch S3 'feature_item' event source.
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
trap 'scripts/trial/common/reset.sh "$RUN_START" --scope=s3' EXIT
npx tsx -e "import {emitEvent} from './server/services/event-bus/emit.ts';emitEvent({source:'feature_item',event_type:'status_changed',session_id:'trial',project_path:process.cwd(),source_pk:'trial-fi-'+Date.now(),payload:{trial:true,status:'completed'}});"
sleep 0.5
N=$(sqlite3 "$DB" "SELECT COUNT(*) FROM events WHERE source='feature_item' AND created_at >= $RUN_START;")
[ "$N" -ge 1 ] || { echo "feature_item event missing" >&2; exit 1; }
echo "feature_item OK ($N row)"
