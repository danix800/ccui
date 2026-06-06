#!/usr/bin/env sh
# vc-02: UPSERT 12 trial-mode keys into knowledge_config, restart dev server.
set -eu
DB=${DB:-server/database/auth.db}
upsert() {
  sqlite3 "$DB" "INSERT INTO knowledge_config(key,value) VALUES('$1','$2') \
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP;"
}
upsert stuck_signals.idle_minutes 1
upsert stuck_signals.retry_loop_window_minutes 1
upsert stuck_signals.timeout_minutes 1
upsert stuck_signals.error_storm_window_minutes 1
upsert stuck_signals.error_storm_count 5
upsert conductor.enabled true
upsert conductor.debounce_seconds 2
upsert conductor.dedup_window_seconds 30
upsert conductor_hub.enabled true
upsert conductor_hub.batch_min_gap_seconds 2
upsert tasks_extractor.enabled false
upsert tasks_extractor.lookback_days 1
npm run dev:stop >/dev/null 2>&1 || true
npm run dev:start >/dev/null 2>&1
sleep 3
BASE=${BASE:-$(node -e "process.stdout.write('http://localhost:'+require('./.claude-code-ui/dev-server.json').server.port)")}
TOKEN=${TOKEN:-$(scripts/trial/common/login.sh)}
printf 'applied 12 keys; reading back via /api/settings/knowledge + sqlite:\n'
# /api/settings/knowledge exposes a curated catalog; hub.* keys not in catalog → fall back to sqlite3
API_JSON=$(curl -sf -H "Authorization: Bearer $TOKEN" "$BASE/api/settings/knowledge")
HUB_GAP=$(sqlite3 "$DB" "SELECT value FROM knowledge_config WHERE key='conductor_hub.batch_min_gap_seconds';")
printf '%s' "$API_JSON" | jq --arg gap "$HUB_GAP" '{idle:(.configs[]|select(.key=="stuck_signals.idle_minutes").value), conductor_enabled:(.configs[]|select(.key=="conductor.enabled").value), hub_gap:$gap}'
