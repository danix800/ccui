// server/services/stuck-signals/idle.ts
//
// S4 idle detector — uses Set<task_id> instead of spec §6.1's naive counter
// (drift-prone; see plan §Spec-vs-Code Inconsistencies #2).

import { raiseSignal, clearSignal } from '@server/services/stuck-signals/sink';

import type { EventRow } from '@server/services/event-bus';
import type { Detector, StuckSignalsConfig } from '@server/services/stuck-signals/types';

interface IdleState {
  lastActivityMs: number;
  inProgressTaskIds: Set<string>;
  projectPath: string;
  raised: boolean;
}

interface TaskPayload {
  task_id: string;
  content?: string;
  from_status: string;
  to_status: string;
}

const SUBTYPE = 'idle';

export function createIdleDetector(): Detector {
  const state = new Map<string, IdleState>();

  function getOrInit(sessionId: string, projectPath: string, now: number): IdleState {
    let s = state.get(sessionId);
    if (!s) {
      s = {
        lastActivityMs: now,
        inProgressTaskIds: new Set(),
        projectPath,
        raised: false,
      };
      state.set(sessionId, s);
    }
    return s;
  }

  return {
    subtype: SUBTYPE,

    onEvent(row: EventRow): void {
      if (!row.session_id) return;
      const sid = row.session_id;
      const project = row.project_path ?? '';
      const now = row.created_at;
      const s = getOrInit(sid, project, now);
      s.lastActivityMs = now;
      if (row.project_path) s.projectPath = row.project_path;

      if (row.source === 'tasks' && row.payload && typeof row.payload === 'object') {
        const p = row.payload as Partial<TaskPayload>;
        if (typeof p.task_id === 'string') {
          if (row.event_type === 'todo_in_progress') {
            s.inProgressTaskIds.add(p.task_id);
          } else if (row.event_type === 'todo_completed' || row.event_type === 'todo_abandoned') {
            s.inProgressTaskIds.delete(p.task_id);
          }
        }
      }

      if (s.raised) {
        clearSignal({ sessionId: sid, subtype: SUBTYPE });
        s.raised = false;
      }
    },

    tick(nowMs: number, cfg: StuckSignalsConfig): void {
      const thresholdMs = cfg.idle_minutes * 60_000;
      for (const [sid, s] of state) {
        if (s.raised) continue;
        if (s.inProgressTaskIds.size === 0) continue;
        const idleMs = nowMs - s.lastActivityMs;
        if (idleMs < thresholdMs) continue;

        const idleMinutesObserved = Math.floor(idleMs / 60_000);
        raiseSignal({
          sessionId: sid,
          projectPath: s.projectPath,
          subtype: SUBTYPE,
          priority: 'normal',
          summary: `Session ${sid} idle for ${idleMinutesObserved} minutes (${s.inProgressTaskIds.size} in_progress task(s))`,
          details: {
            in_progress_task_count: s.inProgressTaskIds.size,
            last_event_at: s.lastActivityMs,
            idle_minutes_observed: idleMinutesObserved,
            thresholds: { idle_minutes: cfg.idle_minutes },
          },
        });
        s.raised = true;
      }
    },

    onSessionEnd(sessionId: string): void {
      const s = state.get(sessionId);
      if (!s) return;
      if (s.raised) clearSignal({ sessionId, subtype: SUBTYPE });
      state.delete(sessionId);
    },
  };
}
