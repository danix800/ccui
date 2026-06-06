// vc-08 (G1a): production extractor flag-on + throttle probe.
import { runTaskExtractionTick } from '../../../server/jobs/task-extraction.ts';
const sid = process.env.VC08_SID, proj = process.env.VC08_PROJ;
const anthropic = { messages: { create: async () => ({ content: [{ type: 'text', text: '{"tasks":[{"ordinal":0,"content":"x","status":"pending"}]}' }] }) } };
const tick = () => runTaskExtractionTick({ now: Date.now(), anthropic, loadMessageTail: async () => [{ role: 'user', content: [{ type: 'text', text: 'x' }] }], project_path: proj, selectCandidates: () => [{ session_id: sid, project_path: proj }] });
console.log('FIRST', JSON.stringify(await tick()));
console.log('SECOND', JSON.stringify(await tick()));
