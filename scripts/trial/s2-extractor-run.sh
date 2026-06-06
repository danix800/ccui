#!/usr/bin/env sh
# vc-07, vc-08: invoke task extractor over a target session.
# Flags: --session=<sid>
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
trap 'scripts/trial/common/reset.sh "$RUN_START" --scope=s0' EXIT
SID=""
while [ $# -gt 0 ]; do
  case "$1" in
    --session=*) SID=${1#--session=} ;;
    *) echo "unknown flag $1" >&2; exit 2 ;;
  esac
  shift
done
[ -n "$SID" ] || { echo "--session=<sid> required" >&2; exit 2; }
PROJ=$(pwd)
export TE_SID=$SID TE_PROJ=$PROJ
# Invoke extractor service directly. Module-level enabled flag is read from knowledge_config.
npx tsx -e "
import('./server/services/task-extraction.ts').then(async (m)=>{
  const fn = m.runTaskExtraction || m.extractTasks || m.taskExtractor;
  if(!fn){ console.error('taskExtractor.entry_missing'); process.exit(0); }
  try{ await fn({session_id:process.env.TE_SID, project_path:process.env.TE_PROJ}); }
  catch(err){ console.error('taskExtractor.invocation_error', err && err.message); }
});
" 2>&1
echo "extractor invoked for session=$SID"
