// server/services/stuck-signals/detector.ts
//
// S4 — small helper that:
//   1. Wraps detector.onEvent in try/catch + log.warn so a detector bug never
//      bubbles into the S3 emit path (belt-and-braces with subscribe.ts's own
//      try/catch at line 121).
//   2. Detects session end events (session_completed / session_aborted) and
//      calls detector.onSessionEnd(sessionId) on every detector that defines
//      it — centralizes Map cleanup so each detector subclass does NOT need
//      to duplicate the "is this an end event?" check.
//
// There is no class hierarchy by design — Detector is a duck-typed interface
// and each subclass is a plain object/class. The helper functions live here
// because they are shared by index.ts dispatch, and they are tiny.

import { createLogger } from '@server/utils/logger';

import type { EventRow } from '@server/services/event-bus';
import type { Detector, StuckSignalsConfig } from '@server/services/stuck-signals/types';

const log = createLogger(import.meta.url);

const SESSION_END_TYPES = new Set(['session_completed', 'session_aborted']);

export function isSessionEnd(row: EventRow): boolean {
  return row.source === 'session' && SESSION_END_TYPES.has(row.event_type);
}

/**
 * Dispatch a single event-bus row to every detector. Per-detector failures
 * are isolated.
 */
export function dispatchEvent(
  detectors: readonly Detector[],
  row: EventRow,
  cfg: StuckSignalsConfig
): void {
  for (const det of detectors) {
    try {
      det.onEvent(row, cfg);
    } catch (err) {
      log.warn('stuck-signals detector.onEvent threw (isolated)', {
        err,
        detector: det.subtype,
        source: row.source,
        type: row.event_type,
      });
    }
  }

  if (isSessionEnd(row) && row.session_id) {
    const sid = row.session_id;
    for (const det of detectors) {
      if (!det.onSessionEnd) continue;
      try {
        det.onSessionEnd(sid);
      } catch (err) {
        log.warn('stuck-signals detector.onSessionEnd threw (isolated)', {
          err,
          detector: det.subtype,
          sessionId: sid,
        });
      }
    }
  }
}

/**
 * Drive the time-based detectors. Called once per setInterval(60s) tick.
 */
export function dispatchTick(
  detectors: readonly Detector[],
  nowMs: number,
  cfg: StuckSignalsConfig
): void {
  for (const det of detectors) {
    if (!det.tick) continue;
    try {
      det.tick(nowMs, cfg);
    } catch (err) {
      log.warn('stuck-signals detector.tick threw (isolated)', {
        err,
        detector: det.subtype,
      });
    }
  }
}
