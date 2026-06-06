#!/usr/bin/env sh
# vc-03 helper: targeted DELETE of trial residue scoped by created_at >= $RUN_START.
# Usage: reset.sh <RUN_START_MS> [--scope=all|s0|s3|s4|s5|s5b|s6]
set -eu
RUN_START=${1:-0}
SCOPE=${2:-"--scope=all"}
SCOPE=${SCOPE#--scope=}
DB=${DB:-server/database/auth.db}
# Convert ms epoch → SQLite UTC string ("YYYY-MM-DD HH:MM:SS") to match CURRENT_TIMESTAMP format.
del() { sqlite3 "$DB" "DELETE FROM $1 WHERE created_at >= datetime(${RUN_START}/1000,'unixepoch');" 2>/dev/null || true; }
case "$SCOPE" in
  all)
    del master_messages; del events; del session_tasks
    del conductor_hub_rankings; del conductor_hub_history; del conductor_hub_user_signals
    ;;
  s0) del session_tasks ;;
  s3) del events ;;
  s4|s5) del master_messages; del events ;;
  s5b) del conductor_hub_rankings; del conductor_hub_history; del conductor_hub_user_signals; del events ;;
  s6) del master_messages; del events ;;
  *) printf 'unknown scope: %s\n' "$SCOPE" >&2; exit 2 ;;
esac
