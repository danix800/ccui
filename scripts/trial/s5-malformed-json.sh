#!/usr/bin/env sh
# WARNING: runs `npm run dev:stop && dev:start`; MUST be invoked from an external shell (see spec §3 external-shell caveat).
# vc-35: malformed JSON via CONDUCTOR_LLM_STUB. Verifies subscriber survives parse error.
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
DB=${DB:-server/database/auth.db}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
trap 'rm -f "$STUB"; scripts/trial/common/reset.sh "$RUN_START" --scope=s5' EXIT
STUB=$(mktemp -t conductor-stub-XXXXXX.json)
printf '{ broken' > "$STUB"
echo "stub=$STUB; restarting dev server with CONDUCTOR_LLM_STUB=…"
npm run dev:stop >/dev/null 2>&1
CONDUCTOR_LLM_STUB="$STUB" npm run dev:start >/dev/null 2>&1
sleep 3
scripts/trial/s4-idle.sh || true
sleep 5
TRIAGE_CNT=$(sqlite3 "$DB" "SELECT COUNT(*) FROM master_messages WHERE type LIKE 'triage:%' AND created_at >= datetime($RUN_START/1000,'unixepoch');")
PARSE_ERR=$(grep -c 'conductor.parse_error\|conductor.spawner.stub' .claude-code-ui/server.log 2>/dev/null || echo 0)
echo "stubbed_triage=$TRIAGE_CNT parse_error_lines=$PARSE_ERR"
# Recovery: unset and re-trigger
npm run dev:stop >/dev/null 2>&1
unset CONDUCTOR_LLM_STUB
npm run dev:start >/dev/null 2>&1
sleep 3
scripts/trial/s4-idle.sh || true
sleep 12
TRIAGE_POST=$(sqlite3 "$DB" "SELECT COUNT(*) FROM master_messages WHERE type LIKE 'triage:%' AND created_at >= datetime($RUN_START/1000,'unixepoch');")
echo "post_recover_triage=$TRIAGE_POST"
