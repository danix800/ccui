// server/__tests__/regressions/conductor-dedup.test.ts
//
// S5 Task 2.2 — sorted full-batch hash + prior-triage lookup (§7).

import { db } from '@server/database/connection';
import { masterMessagesDb } from '@server/database/master-messages';
import { batchHash, findPriorTriageHash } from '@server/services/conductor/dedup';

import type { HydratedSignal } from '@server/services/conductor/types';

const TAG = `conductor-dedup-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const SID = `${TAG}-sess`;

function cleanup(): void {
  // Only delete rows from this test's session OR conductor rows whose details
  // reference our TAG. We MUST NOT delete arbitrary __conductor__ rows because
  // other parallel/regression tests may share that sentinel.
  db.prepare(
    `DELETE FROM master_messages
     WHERE from_session_id = '__conductor__'
       AND (json_extract(details, '$.source_signal_hash') LIKE 'HASH-${TAG}-%'
            OR json_extract(details, '$.source_signal_hash') LIKE 'OLD-${TAG}-%')`
  ).run();
  db.prepare('DELETE FROM master_messages WHERE from_session_id = ?').run(SID);
}

function mk(source_signal_id: number, details: Record<string, unknown>): HydratedSignal {
  return {
    source_signal_id,
    session_id: SID,
    project_path: '/p',
    payload_type: 'stuck_signal:idle',
    priority: 'normal',
    summary: '',
    received_at: 0,
    details,
  };
}

describe('regression: conductor dedup', () => {
  beforeEach(cleanup);
  afterEach(cleanup);

  it('batchHash is stable across member ordering (sorted by source_signal_id)', () => {
    const a = mk(1, { x: 1 });
    const b = mk(2, { y: 2 });
    expect(batchHash([a, b])).toBe(batchHash([b, a]));
  });

  it('batchHash differs when contents differ', () => {
    expect(batchHash([mk(1, { x: 1 })])).not.toBe(batchHash([mk(1, { x: 2 })]));
  });

  it('batchHash of single signal != batchHash of multi-signal containing it (spec §7 rationale)', () => {
    const lone = batchHash([mk(1, { x: 1 })]);
    const multi = batchHash([mk(1, { x: 1 }), mk(2, { y: 2 })]);
    expect(lone).not.toBe(multi);
  });

  it('findPriorTriageHash returns the most recent triage hash for source_signal_id within window', () => {
    // Use a unique signal id per test run to avoid collisions with prior runs
    // (cleanup() above is best-effort but other suites may have left rows
    // referencing low integer source_signal_ids).
    const SIG_ID = 42_000_000 + Math.floor(Math.random() * 1_000_000);
    const HASH = `HASH-${TAG}-${SIG_ID}`;
    masterMessagesDb.createMessage('__conductor__', '/ai-master', 'triage:investigate', 's', {
      priority: 'normal',
      details: { source: 'conductor', source_signal_id: SIG_ID, source_signal_hash: HASH },
    });
    expect(findPriorTriageHash(SIG_ID, 300)).toBe(HASH);
  });

  it('findPriorTriageHash returns null when no prior row exists', () => {
    const NEVER_SEEN = 99_999_900 + Math.floor(Math.random() * 99);
    expect(findPriorTriageHash(NEVER_SEEN, 300)).toBeNull();
  });

  it('findPriorTriageHash ignores rows older than the window', () => {
    // Insert a fresh triage row then query with a 0-second window so nothing
    // qualifies (created_at > datetime('now','-0 seconds') is false for the
    // current second in SQLite).
    const SIG_ID = 77_000_000 + Math.floor(Math.random() * 1_000_000);
    const HASH = `OLD-${TAG}-${SIG_ID}`;
    masterMessagesDb.createMessage('__conductor__', '/ai-master', 'triage:investigate', 's', {
      priority: 'normal',
      details: { source: 'conductor', source_signal_id: SIG_ID, source_signal_hash: HASH },
    });
    expect(findPriorTriageHash(SIG_ID, 0)).toBeNull();
  });
});
