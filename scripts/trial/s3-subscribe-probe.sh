#!/usr/bin/env sh
# vc-10: SDK subscribe() observer — backfill + 1 live + 0 post-unsubscribe.
# Production /ws/events endpoint does not exist; subscriber surface is the
# Node SDK at @server/services/event-bus (subscribe + emitEvent).
set -eu
RUN_START=$(node -e 'console.log(Date.now())')
DB=${DB:-server/database/auth.db}
trap 'scripts/trial/common/reset.sh "$RUN_START" --scope=s3' EXIT
export PROBE_RS=$RUN_START
npx tsx -e "
import('./server/services/event-bus/index.ts').then(async ({subscribe, emitEvent}) => {
  const sid = 'vc10-probe-' + process.env.PROBE_RS;
  const proj = process.cwd();
  const mk = (phase, pk) => ({ source: 'tasks', event_type: 'vc10-' + phase, session_id: sid, project_path: proj, source_pk: pk, payload: { phase } });
  emitEvent(mk('pre', 'pre-' + Date.now()));
  let unsubbed = false; let postUnsub = 0;
  const sub = subscribe({ sources: ['tasks'], sessionId: sid, since: 0 }, (r) => {
    if (unsubbed) { postUnsub++; console.log('phase=post-unsub type=' + r.event_type + ' id=' + r.id); return; }
    const phase = (r.source_pk && r.source_pk.startsWith('pre-')) ? 'backfill' : 'live';
    console.log('phase=' + phase + ' type=' + r.event_type + ' id=' + r.id);
  });
  await new Promise((r) => setTimeout(r, 150));
  emitEvent(mk('live', 'live-' + Date.now()));
  await new Promise((r) => setTimeout(r, 150));
  unsubbed = true; sub.unsubscribe();
  emitEvent(mk('after', 'after-' + Date.now()));
  await new Promise((r) => setTimeout(r, 150));
  console.log('post_unsub_lines=' + postUnsub);
  process.exit(0);
});
"
