// server/services/stuck-signals/timed-out.ts

import { raiseSignal, clearSignal } from '@server/services/stuck-signals/sink';

import type { EventRow } from '@server/services/event-bus';
import type { Detector, StuckSignalsConfig } from '@server/services/stuck-signals/types';

interface TimedOutState {
  createdAtMs: number;
  projectPath: string;
  raised: boolean;
}

const SUBTYPE = 'timed_out';

export function createTimedOutDetector(): Detector {
  const state = new Map<string, TimedOutState>();

  return {
    subtype: SUBTYPE,

    onEvent(row: EventRow): void {
      if (row.source !== 'session') return;
      if (!row.session_id) return;
      const sid = row.session_id;

      if (row.event_type === 'session_created') {
        state.set(sid, {
          createdAtMs: row.created_at,
          projectPath: row.project_path ?? '',
          raised: false,
        });
        return;
      }

      if (row.event_type === 'session_completed' || row.event_type === 'session_aborted') {
        const s = state.get(sid);
        if (!s) return;
        if (s.raised) clearSignal({ sessionId: sid, subtype: SUBTYPE });
        state.delete(sid);
      }
    },

    tick(nowMs: number, cfg: StuckSignalsConfig): void {
      const thresholdMs = cfg.timeout_minutes * 60_000;
      for (const [sid, s] of state) {
        if (s.raised) continue;
        const elapsedMs = nowMs - s.createdAtMs;
        if (elapsedMs < thresholdMs) continue;
        const elapsedMinutes = Math.floor(elapsedMs / 60_000);
        raiseSignal({
          sessionId: sid,
          projectPath: s.projectPath,
          subtype: SUBTYPE,
          priority: 'high',
          summary: `Session ${sid} has been running for ${elapsedMinutes} minutes without completion`,
          details: {
            created_at: s.createdAtMs,
            elapsed_minutes: elapsedMinutes,
            thresholds: { timeout_minutes: cfg.timeout_minutes },
          },
        });
        s.raised = true;
      }
    },

    onSessionEnd(sessionId: string): void {
      // session_completed / session_aborted are handled in onEvent above,
      // but the dispatcher also calls this — make it idempotent.
      const s = state.get(sessionId);
      if (!s) return;
      if (s.raised) clearSignal({ sessionId, subtype: SUBTYPE });
      state.delete(sessionId);
    },
  };
}
