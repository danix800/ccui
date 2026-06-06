#!/usr/bin/env sh
# vc-03 helper: targeted DELETE of trial residue scoped by created_at >= $RUN_START.
# Usage: reset.sh <RUN_START_MS> [--scope=all|s0|s3|s4|s5|s5b|s6]
set -eu
RUN_START=${1:-0}
SCOPE=${2:-"--scope=all"}
SCOPE=${SCOPE#--scope=}
DB=${DB:-server/database/auth.db}
# master_messages.created_at is DATETIME TEXT (CURRENT_TIMESTAMP fmt); events/session_tasks/
# conductor_hub_user_signals are INT ms. hub_rankings/hub_history use ranked_at/ran_at INT ms.
del_dt()  { sqlite3 "$DB" "DELETE FROM $1 WHERE created_at >= datetime(${RUN_START}/1000,'unixepoch');" 2>/dev/null || true; }
del_int() { sqlite3 "$DB" "DELETE FROM $1 WHERE ${2:-created_at} >= ${RUN_START};" 2>/dev/null || true; }
case "$SCOPE" in
  all)
    del_dt master_messages; del_int events; del_int session_tasks
    del_int conductor_hub_rankings ranked_at
    del_int conductor_hub_history ran_at
    del_int conductor_hub_user_signals
    ;;
  s0) del_int session_tasks ;;
  s3) del_int events ;;
  s4|s5) del_dt master_messages; del_int events ;;
  s5b) del_int conductor_hub_rankings ranked_at; del_int conductor_hub_history ran_at; del_int conductor_hub_user_signals; del_int events ;;
  s6) del_dt master_messages; del_int events ;;
  *) printf 'unknown scope: %s\n' "$SCOPE" >&2; exit 2 ;;
esac
