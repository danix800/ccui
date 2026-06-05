// server/__tests__/regressions/conductor-loop.test.ts
//
// S5 Conductor Task 3.1 — loop-prevention regression.
//
// handleBusRow MUST drop:
//   1. Our own triage:* writes (details.source === 'conductor', OR more
//      generally any row whose payload.type does NOT start with
//      'stuck_signal:'). Without this guard, every triage write would echo
//      back via the messages source and the conductor would re-triage its
//      own output indefinitely.
//   2. Rows whose source is NOT 'messages' (defense-in-depth — subscribe()
//      already filters by source whitelist, but we double-check at the
//      handler so the filter survives wiring changes).
//
// Both tests assert __test_debouncerSize() === 0 after handleBusRow, proving
// the filter rejected the row BEFORE it reached the debouncer.

import { knowledgeDb } from '@server/database/knowledge';
import {
  __test_debouncerSize,
  handleBusRow,
  startConductor,
  stopConductor,
} from '@server/services/conductor';

import type { EventRow } from '@server/services/event-bus';

const KEYS = [
  'conductor.enabled',
  'conductor.debounce_seconds',
  'conductor.dedup_window_seconds',
  'conductor.model_high',
  'conductor.model_normal',
  'conductor.max_context_events',
  'conductor.max_context_chat_messages',
  'conductor.shutdown_grace_seconds',
];

function cleanupConfig(): void {
  knowledgeDb.deleteConfigKeys(KEYS);
}

function enableConductor(): void {
  knowledgeDb.setConfig('conductor.enabled', 1, 'human');
}

describe('regression: conductor loop-prevention filter', () => {
  beforeEach(() => {
    cleanupConfig();
    enableConductor();
  });
  afterEach(async () => {
    await stopConductor();
    cleanupConfig();
  });

  it('drops triage:* own-write rows (details.source=conductor) — no debouncer entry created', () => {
    startConductor();
    const ownTriageEcho: EventRow = {
      id: 9001,
      source: 'messages',
      event_type: 'message_created',
      session_id: 'target-session',
      project_path: '/tmp/p',
      source_pk: '9001',
      payload: { type: 'triage:investigate', details: { source: 'conductor' } },
      created_at: Date.now(),
    };
    handleBusRow(ownTriageEcho);
    expect(__test_debouncerSize()).toBe(0);
  });

  it('drops rows whose source is not "messages" (defense-in-depth)', () => {
    startConductor();
    const wrongSource: EventRow = {
      id: 9002,
      source: 'harness',
      event_type: 'task_changed',
      session_id: 'target-session',
      project_path: '/tmp/p',
      source_pk: '9002',
      payload: { type: 'stuck_signal:idle' },
      created_at: Date.now(),
    };
    handleBusRow(wrongSource);
    expect(__test_debouncerSize()).toBe(0);
  });
});
