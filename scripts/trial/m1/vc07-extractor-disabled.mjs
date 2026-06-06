// vc-07 (G1a): production extractor flag-off probe.
// G0 script imports server/services/task-extraction.ts (missing); real path is server/jobs.
import { runTaskExtractionTick } from '../../../server/jobs/task-extraction.ts';
const r = await runTaskExtractionTick({ now: Date.now(), anthropic: null, loadMessageTail: async () => [], project_path: process.env.VC07_PROJ });
console.log('RESULT', JSON.stringify(r));
