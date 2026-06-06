#!/usr/bin/env sh
# vc-04, vc-05: S0 TodoWrite persistence + UPSERT-no-row-growth.
# Modes: --mode=create (3 todos, new SID) | --mode=update --session=<sid> (flip todo[0] → in_progress)
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
trap 'scripts/trial/common/reset.sh "$RUN_START" --scope=s0' EXIT
MODE=create; SID=""
while [ $# -gt 0 ]; do
  case "$1" in
    --mode=*) MODE=${1#--mode=} ;;
    --session=*) SID=${1#--session=} ;;
    *) echo "unknown flag $1" >&2; exit 2 ;;
  esac
  shift
done
[ -n "$SID" ] || SID="trial-s0-$(node -e 'process.stdout.write(Date.now().toString(36))')"
PROJ=$(pwd)
export S0_SID=$SID S0_PROJ=$PROJ
if [ "$MODE" = "create" ]; then
  npx tsx -e "
import {sessionTasksDb} from './server/database/session-tasks.ts';
sessionTasksDb.upsertFrame({session_id:process.env.S0_SID,project_path:process.env.S0_PROJ,frame_id:'trial-s0-frame',items:[
  {ordinal:0,content:'trial todo 1',status:'pending'},
  {ordinal:1,content:'trial todo 2',status:'pending'},
  {ordinal:2,content:'trial todo 3',status:'pending'},
]});
"
else
  npx tsx -e "
import {sessionTasksDb} from './server/database/session-tasks.ts';
sessionTasksDb.upsertFrame({session_id:process.env.S0_SID,project_path:process.env.S0_PROJ,frame_id:'trial-s0-frame',items:[
  {ordinal:0,content:'trial todo 1',status:'in_progress'},
  {ordinal:1,content:'trial todo 2',status:'pending'},
  {ordinal:2,content:'trial todo 3',status:'pending'},
]});
"
fi
printf 'SID=%s\n' "$SID"
