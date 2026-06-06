#!/usr/bin/env sh
# vc-01 helper: POST /api/auth/login → echo JWT to stdout
set -eu
BASE=${BASE:-$(node -e "try{process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)}catch(_){process.stdout.write('http://localhost:5174')}")}
USER=${TRIAL_USER:-test}
PASS=${TRIAL_PASS:-test1234}
TOK=$(curl -sf -X POST "$BASE/api/auth/login" \
  -H "Content-Type: application/json" \
  -d "{\"username\":\"$USER\",\"password\":\"$PASS\"}" | jq -r .token)
[ -n "$TOK" ] && [ "$TOK" != "null" ] || { printf 'login failed for user=%s\n' "$USER" >&2; exit 1; }
printf '%s' "$TOK"
