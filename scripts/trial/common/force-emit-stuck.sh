#!/usr/bin/env sh
# Helper: insert a synthetic stuck_signal / triage row via masterMessagesDb,
# then bridge the same event into the dev-server's in-process event bus.
#
# Why the bridge:
# This script runs inside a `npx tsx -e ...` subprocess. The event bus
# (`server/services/event-bus`) is a per-process EventEmitter, so the
# `emitEvent(...)` triggered by `masterMessagesDb.createMessage` lives and
# dies inside the subprocess — the dev-server's conductor-hook / inbox
# subscribers never see it. See:
#   docs/superpowers/backlog/2026-06-06-event-bus-cross-process-gap.md
#   docs/superpowers/trial/vc-24-20260607-095545.md (STRATEGY=force RED state)
#
# By default this script now POSTs the same event to
# `/api/_debug/events:emit` (NODE_ENV-gated, no-auth dev route) so an
# in-process subscriber receives the broadcast and fan-out fires.
#
# Flags:
#   --type=stuck_signal:idle|stuck_signal:timed_out|triage:investigate
#   --severity=high|normal|low
#   --source_pk=<id>
#   --triage=high|low
#   --session_id=<sid>
#   --no-bridge          skip the in-process bridge POST (keeps the legacy
#                        cross-process-only behavior, useful only for tests
#                        that intentionally exercise the cross-process gap)
set -eu
TYPE=stuck_signal:idle; SEV=normal; SRCPK=""; SID=""; BRIDGE=1
while [ $# -gt 0 ]; do
  case "$1" in
    --type=*) TYPE=${1#--type=} ;;
    --severity=*) SEV=${1#--severity=} ;;
    --source_pk=*) SRCPK=${1#--source_pk=} ;;
    --triage=*) TYPE=triage:investigate; SEV=${1#--triage=} ;;
    --session_id=*) SID=${1#--session_id=} ;;
    --no-bridge) BRIDGE=0 ;;
    *) printf 'unknown flag: %s\n' "$1" >&2; exit 2 ;;
  esac
  shift
done
[ -n "$SID" ] || SID="trial-$(node -e 'process.stdout.write(Math.random().toString(36).slice(2,10))')"
[ -n "$SRCPK" ] || SRCPK="$(node -e 'process.stdout.write(String(Date.now()))')"
PROJ=$(pwd)
export FORCE_TYPE=$TYPE FORCE_SEV=$SEV FORCE_SRCPK=$SRCPK FORCE_SID=$SID FORCE_PROJ=$PROJ
JSON=$(npx tsx -e "
import { masterMessagesDb } from './server/database/master-messages.ts';
const t=process.env.FORCE_TYPE, s=process.env.FORCE_SEV, sid=process.env.FORCE_SID;
const details = { source_pk: process.env.FORCE_SRCPK, severity: s, synthetic: true, next_steps: [{ step: 'trial-force-emit', why: 'fixture' }] };
const summary = 'trial-' + t + ' for ' + sid;
const r = masterMessagesDb.createMessage(sid, process.env.FORCE_PROJ, t, summary, { priority: s==='high'?'high':'normal', details });
process.stdout.write(JSON.stringify({ id: String(r.id), type: t, session_id: sid, source_pk: process.env.FORCE_SRCPK }) + '\n');
")
# Stdout contract: callers parse this JSON line as the row receipt. Keep
# bridge output on stderr so it never contaminates the contract.
printf '%s\n' "$JSON"

if [ "$BRIDGE" = "1" ]; then
  PORT=$(node -e "try{process.stdout.write(String(require('./.claude-code-ui/dev-server.json').server.port))}catch(_){process.stdout.write('3001')}")
  ROW_ID=$(printf '%s' "$JSON" | node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{try{process.stdout.write(JSON.parse(s).id)}catch(_){process.stdout.write("")}})')
  # NB: NewEvent.payload is `Record<string, unknown> | undefined`. We mirror
  # the in-process emitEvent in master-messages.ts:121 so downstream
  # subscribers see the same shape they get from the production code path.
  BODY=$(PRIORITY=$([ "$SEV" = "high" ] && echo high || echo normal) ROW_ID=$ROW_ID TYPE=$TYPE node -e '
    process.stdout.write(JSON.stringify({
      source: "messages",
      event_type: "message_created",
      session_id: process.env.FORCE_SID,
      project_path: process.env.FORCE_PROJ,
      source_pk: process.env.ROW_ID || process.env.FORCE_SRCPK,
      payload: { type: process.env.TYPE, priority: process.env.PRIORITY, status: "pending", synthetic: true, force_emit_bridge: true }
    }));
  ')
  # Use curl --silent --show-error so failures surface on stderr without
  # affecting stdout. The bridge POST is best-effort: if it fails the script
  # still exits 0 because the master_messages row has been written.
  printf 'bridge POST /api/_debug/events:emit (port=%s) row_id=%s\n' "$PORT" "$ROW_ID" >&2
  curl --silent --show-error --max-time 5 \
    -X POST "http://localhost:${PORT}/api/_debug/events:emit" \
    -H 'Content-Type: application/json' \
    -d "$BODY" >&2 || printf 'bridge POST failed (continuing)\n' >&2
  printf '\n' >&2
fi
