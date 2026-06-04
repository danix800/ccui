// server/services/stuck-signals/types.ts
//
// S4 Stuck Signals — shared types. No runtime values except the SUBTYPES tuple
// so the Sink and tests can iterate cleanly.

import type { EventRow } from '@server/services/event-bus';

export type Subtype = 'idle' | 'retry_loop' | 'timed_out' | 'error_storm';

export const SUBTYPES: readonly Subtype[] = [
  'idle',
  'retry_loop',
  'timed_out',
  'error_storm',
] as const;

export type Priority = 'normal' | 'high';

// Sink contract — what detectors hand to the Sink.
export interface RaiseInput {
  sessionId: string;
  projectPath: string;
  subtype: Subtype;
  priority: Priority;
  summary: string;
  details: Record<string, unknown>;
}

export interface ClearInput {
  sessionId: string;
  subtype: Subtype;
}

// Configuration snapshot — read once per tick, passed to detectors.
export interface StuckSignalsConfig {
  idle_minutes: number;
  retry_loop_k: number;
  retry_loop_window_minutes: number;
  timeout_minutes: number;
  error_storm_count: number;
  error_storm_window_minutes: number;
}

// Detector contract — Phase 2 detectors implement this. `tick` is optional;
// only `idle` and `timed_out` need it. `onSessionEnd` is a convenience hook so
// the detector dispatcher can centralize Map cleanup on session_completed /
// session_aborted (every detector does the same Map.delete).
export interface Detector {
  readonly subtype: Subtype;
  onEvent(row: EventRow, cfg: StuckSignalsConfig): void;
  tick?(nowMs: number, cfg: StuckSignalsConfig): void;
  onSessionEnd?(sessionId: string): void;
}
