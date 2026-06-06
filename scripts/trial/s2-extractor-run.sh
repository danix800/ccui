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
# Invoke runTaskExtractionTick directly. Module-level enabled flag is read from
# knowledge_config (key=`extractor.enabled`). Anthropic + loadMessageTail are
# stubbed so the tick is hermetic; selectCandidates pins the target session.
# Wrapped in async IIFE because tsx -e defaults to cjs (no top-level await).
npx tsx -e "
import('./server/jobs/task-extraction.ts').then(async ({runTaskExtractionTick}) => {
  const sid = process.env.TE_SID, proj = process.env.TE_PROJ;
  const anthropic = { messages: { create: async () => ({ content: [{ type: 'text', text: '{\"tasks\":[{\"ordinal\":0,\"content\":\"trial-llm\",\"active_form\":\"trial-llm-running\",\"status\":\"pending\",\"confidence\":0.9}]}' }] }) } };
  const r = await runTaskExtractionTick({
    now: Date.now(),
    anthropic,
    loadMessageTail: async () => [{ role: 'user', content: [{ type: 'text', text: 'x' }] }],
    selectCandidates: () => [{ session_id: sid, project_path: proj }],
    project_path: proj,
  });
  console.log('TICK_RESULT', JSON.stringify(r));
});
" 2>&1
echo "extractor invoked for session=$SID"
