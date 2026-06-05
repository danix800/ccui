// server/services/hub-agent/model-router.ts
//
// S5b §8.2 — pick the LLM model for a given drained batch.
//
//   high signals (triage:abort_session, stuck_signal:timed_out,
//                 stuck_signal:error_storm)    → opus
//   warm signals (triage:investigate,
//                 stuck_signal:idle,
//                 stuck_signal:retry_loop)     → sonnet
//   anything else / empty batch                → haiku (cool)
//
// Hot wins over warm wins over cool. We classify on payload.type;
// non-message rows (tasks, session, harness…) are treated as cool.

import type { EventRow } from '@server/services/event-bus';
import type { HubAgentConfig } from '@server/utils/knowledge-config';

const HIGH_TYPES = new Set<string>([
  'triage:abort_session',
  'stuck_signal:timed_out',
  'stuck_signal:error_storm',
]);

const WARM_TYPES = new Set<string>([
  'triage:investigate',
  'stuck_signal:idle',
  'stuck_signal:retry_loop',
]);

function payloadType(row: EventRow): string {
  const p = row.payload as { type?: unknown } | null | undefined;
  return p && typeof p.type === 'string' ? p.type : '';
}

export function isHighSeverity(row: EventRow): boolean {
  return HIGH_TYPES.has(payloadType(row));
}

export function isWarmSeverity(row: EventRow): boolean {
  return WARM_TYPES.has(payloadType(row));
}

export function pickModel(batch: EventRow[], cfg: HubAgentConfig): string {
  if (batch.length === 0) return cfg.model_cool;
  if (batch.some(isHighSeverity)) return cfg.model_hot;
  if (batch.some(isWarmSeverity)) return cfg.model_warm;
  return cfg.model_cool;
}
