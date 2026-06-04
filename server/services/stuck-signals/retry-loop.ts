// server/services/stuck-signals/retry-loop.ts

import { raiseSignal, clearSignal } from '@server/services/stuck-signals/sink';

import type { EventRow } from '@server/services/event-bus';
import type { Detector, StuckSignalsConfig } from '@server/services/stuck-signals/types';

interface Flip {
  from: string;
  to: string;
  at: number;
  content: string;
}

interface TaskState {
  flips: Flip[];
  raised: boolean;
  raisedTaskId: string | null; // Which task triggered the active pending row (for clearing)
}

interface SessionState {
  projectPath: string;
  tasks: Map<string, TaskState>;
  // Sink dedup key is (sid, type) — only one pending row per session per subtype.
  // raisedTaskId tracks which task currently "owns" that row so we know when to clear.
  raisedTaskId: string | null;
}

const SUBTYPE = 'retry_loop';
const FLIP_TYPES = new Set(['todo_in_progress', 'todo_completed', 'todo_abandoned']);

interface TaskPayload {
  task_id: string;
  content?: string;
  from_status: string;
  to_status: string;
}

export function createRetryLoopDetector(): Detector {
  const state = new Map<string, SessionState>();

  function pruneFlips(flips: Flip[], cutoff: number): void {
    let i = 0;
    while (i < flips.length && flips[i].at < cutoff) i++;
    if (i > 0) flips.splice(0, i);
  }

  return {
    subtype: SUBTYPE,

    onEvent(row: EventRow, cfg: StuckSignalsConfig): void {
      if (row.source !== 'tasks') return;
      if (!FLIP_TYPES.has(row.event_type)) return;
      if (!row.session_id) return;
      const p = row.payload as Partial<TaskPayload> | null;
      if (!p || typeof p.task_id !== 'string') return;

      const sid = row.session_id;
      const project = row.project_path ?? '';
      const windowMs = cfg.retry_loop_window_minutes * 60_000;
      const now = row.created_at;
      const cutoff = now - windowMs;

      let session = state.get(sid);
      if (!session) {
        session = { projectPath: project, tasks: new Map(), raisedTaskId: null };
        state.set(sid, session);
      }
      session.projectPath = project || session.projectPath;

      // Prune ALL tasks' flips first so a clear check is accurate even for the
      // task currently owning the pending row.
      for (const ts of session.tasks.values()) {
        pruneFlips(ts.flips, cutoff);
      }

      let ts = session.tasks.get(p.task_id);
      if (!ts) {
        ts = { flips: [], raised: false, raisedTaskId: null };
        session.tasks.set(p.task_id, ts);
      }
      ts.flips.push({
        from: p.from_status ?? '',
        to: p.to_status ?? '',
        at: now,
        content: p.content ?? '',
      });

      // Try clear FIRST: if the task that owns the pending row has aged out,
      // clear and free the slot so a different task can raise on the same tick.
      if (session.raisedTaskId !== null) {
        const owner = session.tasks.get(session.raisedTaskId);
        if (!owner || owner.flips.length === 0) {
          clearSignal({ sessionId: sid, subtype: SUBTYPE });
          if (owner) owner.raised = false;
          session.raisedTaskId = null;
        }
      }

      // Raise check.
      if (session.raisedTaskId === null && ts.flips.length >= cfg.retry_loop_k) {
        const content = ts.flips[ts.flips.length - 1].content.slice(0, 120);
        raiseSignal({
          sessionId: sid,
          projectPath: session.projectPath,
          subtype: SUBTYPE,
          priority: 'normal',
          summary: `Session ${sid} task "${content}" flipped ${ts.flips.length} times in ${cfg.retry_loop_window_minutes} minutes`,
          details: {
            task_id: p.task_id,
            task_content: content,
            flip_count: ts.flips.length,
            window_minutes: cfg.retry_loop_window_minutes,
            flip_history: ts.flips.map((f) => ({ from: f.from, to: f.to, at: f.at })),
            thresholds: { k: cfg.retry_loop_k, window_minutes: cfg.retry_loop_window_minutes },
          },
        });
        ts.raised = true;
        session.raisedTaskId = p.task_id;
      } else if (session.raisedTaskId === p.task_id && ts.flips.length >= cfg.retry_loop_k) {
        // Same owner — refresh the pending row (UPDATE path) by raising again.
        const content = ts.flips[ts.flips.length - 1].content.slice(0, 120);
        raiseSignal({
          sessionId: sid,
          projectPath: session.projectPath,
          subtype: SUBTYPE,
          priority: 'normal',
          summary: `Session ${sid} task "${content}" flipped ${ts.flips.length} times in ${cfg.retry_loop_window_minutes} minutes`,
          details: {
            task_id: p.task_id,
            task_content: content,
            flip_count: ts.flips.length,
            window_minutes: cfg.retry_loop_window_minutes,
            flip_history: ts.flips.map((f) => ({ from: f.from, to: f.to, at: f.at })),
            thresholds: { k: cfg.retry_loop_k, window_minutes: cfg.retry_loop_window_minutes },
          },
        });
      }
    },

    onSessionEnd(sessionId: string): void {
      const s = state.get(sessionId);
      if (!s) return;
      if (s.raisedTaskId !== null) clearSignal({ sessionId, subtype: SUBTYPE });
      state.delete(sessionId);
    },
  };
}
