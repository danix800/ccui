// vc-10 (G1a): Node SDK subscribe() probe. G0 assumed /ws/events WS (does not exist).
import { subscribe, emitEvent } from '../../../server/services/event-bus/index.ts';
const make = (phase, pk) => ({ source: 'tasks', event_type: 'vc10-' + phase, session_id: 'vc10', project_path: process.cwd(), source_pk: pk, payload: { phase } });
emitEvent(make('pre', 'pre-' + Date.now()));
const obs = { backfill: 0, live: 0, postUnsub: 0 };
let unsubbed = false;
const sub = subscribe({ sources: ['tasks'], sessionId: 'vc10', since: 0 }, (r) => {
  if (unsubbed) obs.postUnsub++;
  else if (r.source_pk?.startsWith('pre-')) obs.backfill++;
  else obs.live++;
});
await new Promise((r) => setTimeout(r, 200));
emitEvent(make('live', 'live-' + Date.now()));
await new Promise((r) => setTimeout(r, 200));
unsubbed = true; sub.unsubscribe();
emitEvent(make('after', 'after-' + Date.now()));
await new Promise((r) => setTimeout(r, 200));
console.log('OBSERVED', JSON.stringify(obs));
process.exit(0);
