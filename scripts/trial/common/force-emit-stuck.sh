#!/usr/bin/env sh
# Helper: insert a synthetic stuck_signal / triage row via masterMessagesDb
# Bypasses S4 detectors but exercises the same write+event-bus mirror as production.
# Flags: --type=stuck_signal:idle|stuck_signal:timed_out|triage:investigate
#        --severity=high|normal|low  --source_pk=<id>  --triage=high|low  --session_id=<sid>
set -eu
TYPE=stuck_signal:idle; SEV=normal; SRCPK=""; SID=""
while [ $# -gt 0 ]; do
  case "$1" in
    --type=*) TYPE=${1#--type=} ;;
    --severity=*) SEV=${1#--severity=} ;;
    --source_pk=*) SRCPK=${1#--source_pk=} ;;
    --triage=*) TYPE=triage:investigate; SEV=${1#--triage=} ;;
    --session_id=*) SID=${1#--session_id=} ;;
    *) printf 'unknown flag: %s\n' "$1" >&2; exit 2 ;;
  esac
  shift
done
[ -n "$SID" ] || SID="trial-$(node -e 'process.stdout.write(Math.random().toString(36).slice(2,10))')"
[ -n "$SRCPK" ] || SRCPK="$(node -e 'process.stdout.write(String(Date.now()))')"
PROJ=$(pwd)
export FORCE_TYPE=$TYPE FORCE_SEV=$SEV FORCE_SRCPK=$SRCPK FORCE_SID=$SID FORCE_PROJ=$PROJ
npx tsx -e "
import { masterMessagesDb } from './server/database/master-messages.ts';
const t=process.env.FORCE_TYPE, s=process.env.FORCE_SEV, sid=process.env.FORCE_SID;
const details = { source_pk: process.env.FORCE_SRCPK, severity: s, synthetic: true, next_steps: [{ step: 'trial-force-emit', why: 'fixture' }] };
const summary = 'trial-' + t + ' for ' + sid;
const r = masterMessagesDb.createMessage(sid, process.env.FORCE_PROJ, t, summary, { priority: s==='high'?'high':'normal', details });
process.stdout.write(JSON.stringify({ id: String(r.id), type: t, session_id: sid, source_pk: process.env.FORCE_SRCPK }) + '\n');
"
