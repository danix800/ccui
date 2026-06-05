// server/services/conductor/severity.ts
//
// S5 §5 — hardcoded payload.type → severity table. Batch severity is the
// max across members (high > normal > low). Unknown types default to normal
// (defensive — should never happen at runtime because the subscriber's
// payload filter only admits payload.type.startsWith('stuck_signal:')).

import type { HydratedSignal, Severity } from '@server/services/conductor/types';

const TABLE: Record<string, Severity> = {
  'stuck_signal:idle': 'normal',
  'stuck_signal:retry_loop': 'normal',
  'stuck_signal:timed_out': 'high',
  'stuck_signal:error_storm': 'high',
};

const RANK: Record<Severity, number> = { high: 2, normal: 1, low: 0 };

export function severityForPayloadType(t: string): Severity {
  return TABLE[t] ?? 'normal';
}

export function batchSeverity(batch: readonly HydratedSignal[]): Severity {
  let best: Severity = 'normal';
  for (const s of batch) {
    const sev = severityForPayloadType(s.payload_type);
    if (RANK[sev] > RANK[best]) best = sev;
  }
  return best;
}
