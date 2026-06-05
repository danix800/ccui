// server/__tests__/regressions/conductor-e2e.test.ts
//
// S5 Conductor Task 3.3 — end-to-end regression.
//
// Drives the real handler chain: subscriber → filter → debouncer → hydrate
// → context → (mocked) spawn → writer. The Anthropic SDK is mocked at the
// module boundary via jest.unstable_mockModule so we never go to the network.
//
// Two regressions in one suite:
//   1. A `stuck_signal:*` event produces exactly one spawn call and exactly
//      one `triage:*` row in master_messages with provenance pointing back
//      at the source signal (§2, §10).
//   2. The bus event emitted by our own `triage:*` write does NOT re-enter
//      the conductor — the loop-prevention filter (§12) prevents the spawn
//      count from ever growing beyond 1 (end-to-end proof of conductor-loop).

import { jest } from '@jest/globals';

import { db } from '@server/database/connection';
import { knowledgeDb } from '@server/database/knowledge';
import { masterMessagesDb } from '@server/database/master-messages';

import type { ConductorContext, TriagePayload } from '@server/services/conductor/types';

// ---------------------------------------------------------------------------
// Mock the spawner module BEFORE the conductor index is dynamically imported.
// Returning a payload whose ids are taken from the live context guarantees
// the writer's `details.source_signal_id` / `details.target_session_id` are
// exact echoes of what the debouncer drained — letting the assertions match
// without us pre-computing master_messages row ids.
// ---------------------------------------------------------------------------

const mockSpawn = jest.fn<(ctx: ConductorContext) => Promise<TriagePayload | null>>(async (ctx) => {
  const latest = ctx.batch[ctx.batch.length - 1];
  return {
    severity: 'normal',
    recommended_action: 'investigate',
    target_session_id: ctx.target_session_id,
    source_signal_id: latest.source_signal_id,
    rationale: 'mock triage rationale',
    next_steps: [{ step: 'inspect session', owner: 'agent', urgency: 'soon' }],
  };
});

jest.unstable_mockModule('@server/services/conductor/spawner', () => ({
  spawnTriageSession: mockSpawn,
  abortAllInflight: jest.fn(),
  inflightSettled: jest.fn(async () => [] as unknown[]),
  inflightCount: jest.fn(() => 0),
}));

// Dynamic import AFTER mock is registered.
const { startConductor, stopConductor } = await import('@server/services/conductor');

// ---------------------------------------------------------------------------
// Test fixtures — unique TAG per run keeps rows isolated across DB reuse.
// ---------------------------------------------------------------------------

const TAG = `conductor-e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const SID = `${TAG}-sess`;
const PROJECT = `/tmp/${TAG}`;

const CONFIG_KEYS = [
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
  knowledgeDb.deleteConfigKeys(CONFIG_KEYS);
}

function cleanupRows(): void {
  // Triage rows are authored by the conductor sentinel session, so we sweep
  // by either the originating SID or the suggested_target (which we set to
  // SID via the mock payload).
  db.prepare('DELETE FROM master_messages WHERE from_session_id = ?').run(SID);
  db.prepare('DELETE FROM master_messages WHERE suggested_target = ?').run(SID);
  db.prepare('DELETE FROM events WHERE session_id = ?').run(SID);
}

function enableConductorFast(): void {
  // 1 second debounce keeps tests fast while still exercising the real timer.
  // Real timers (not jest.useFakeTimers) because the dedup SQL relies on
  // datetime('now') — fake timers would diverge from the SQL clock and
  // produce false positives on dedup.
  knowledgeDb.setConfig('conductor.enabled', 1, 'human');
  knowledgeDb.setConfig('conductor.debounce_seconds', 1, 'human');
  knowledgeDb.setConfig('conductor.dedup_window_seconds', 300, 'human');
}

function emitStuckSignal(summary: string, subtype = 'idle'): number {
  // Use the real master-messages writer — this both INSERTs the row AND
  // emits a `messages.message_created` bus event with the row id as
  // source_pk. That mirrors exactly how S4's sink writes stuck signals
  // in production.
  const result = masterMessagesDb.createMessage(SID, PROJECT, `stuck_signal:${subtype}`, summary, {
    priority: 'normal',
    details: { subtype, idle_ms: 30_000 },
  });
  return Number(result.id);
}

// Wait for the debounce window + a small safety buffer for processBatch's
// async work (hydrate → context → mocked spawn → writeTriage).
const DEBOUNCE_WAIT_MS = 1500;
function waitForDrain(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, DEBOUNCE_WAIT_MS));
}

interface MasterMessageRow {
  id: number;
  type: string;
  details: string | null;
  suggested_target: string | null;
}

function findTriageRowsFor(targetSession: string): MasterMessageRow[] {
  return db
    .prepare(
      `SELECT id, type, details, suggested_target
         FROM master_messages
        WHERE type LIKE 'triage:%' AND suggested_target = ?
        ORDER BY id ASC`
    )
    .all(targetSession) as MasterMessageRow[];
}

describe(`regression: conductor end-to-end [${TAG}]`, () => {
  beforeEach(() => {
    cleanupConfig();
    cleanupRows();
    mockSpawn.mockClear();
    enableConductorFast();
  });
  afterEach(async () => {
    await stopConductor();
    cleanupRows();
    cleanupConfig();
  });

  it('stuck_signal:* → mocked spawn called once → triage row written with provenance', async () => {
    startConductor();

    const sourceSignalId = emitStuckSignal('session has been idle 30m');

    await waitForDrain();

    expect(mockSpawn).toHaveBeenCalledTimes(1);
    const ctxArg = mockSpawn.mock.calls[0][0];
    expect(ctxArg.target_session_id).toBe(SID);
    expect(ctxArg.batch).toHaveLength(1);
    expect(ctxArg.batch[0].source_signal_id).toBe(sourceSignalId);
    expect(ctxArg.batch[0].payload_type).toBe('stuck_signal:idle');

    const triages = findTriageRowsFor(SID);
    expect(triages).toHaveLength(1);
    const row = triages[0];
    expect(row.type).toBe('triage:investigate');
    expect(row.suggested_target).toBe(SID);
    expect(row.details).not.toBeNull();
    const details = JSON.parse(row.details!) as Record<string, unknown>;
    expect(details.source).toBe('conductor');
    expect(details.target_session_id).toBe(SID);
    expect(details.source_signal_id).toBe(sourceSignalId);
    expect(details.recommended_action).toBe('investigate');
  });

  it('triage:* echo on the bus does NOT re-enter the conductor (loop-prevention end-to-end)', async () => {
    startConductor();

    emitStuckSignal('idle again');
    await waitForDrain();

    // First drain should have spawned exactly once and written a triage row.
    // That triage write itself emits a `messages.message_created` event with
    // payload.type='triage:investigate' which travels through the same bus
    // listener — if §12 broke, we'd see a second spawn.
    expect(mockSpawn).toHaveBeenCalledTimes(1);
    expect(findTriageRowsFor(SID)).toHaveLength(1);

    // Wait a full debounce window again to make sure no delayed re-entry
    // is hiding behind the timer.
    await waitForDrain();

    expect(mockSpawn).toHaveBeenCalledTimes(1);
    expect(findTriageRowsFor(SID)).toHaveLength(1);
  });
});
