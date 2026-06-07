#!/usr/bin/env sh
# vc-09 (1/6): touch S3 'harness' event source.
set -eu
RUN_START=$(node -e 'console.log(Math.floor(Date.now()/1000)*1000)')  # floor to events.created_at sec precision
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
trap 'scripts/trial/common/reset.sh "$RUN_START" --scope=s3' EXIT
# Cross-process bridge: POST to dev-server's /api/_debug/events:emit so the
# in-process EventBus sees the emit (npx tsx -e ran a sibling Node process
# whose EventEmitter never reached the dev-server detectors).
BODY=$(node -e "process.stdout.write(JSON.stringify({source:'harness',event_type:'fl_create',session_id:'trial',project_path:process.cwd(),source_pk:String(Date.now()),payload:{trial:true}}))")
curl -sf -X POST "$BASE/api/_debug/events:emit" -H 'Content-Type: application/json' -d "$BODY" >/dev/null
sleep 0.5
N=$(sqlite3 "$DB" "SELECT COUNT(*) FROM events WHERE source='harness' AND created_at >= $RUN_START;")
[ "$N" -ge 1 ] || { echo "harness event missing" >&2; exit 1; }
echo "harness OK ($N row)"
