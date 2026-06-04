// server/services/stuck-signals/error-storm.ts

import { raiseSignal, clearSignal } from '@server/services/stuck-signals/sink';

import type { EventRow } from '@server/services/event-bus';
import type { Detector, StuckSignalsConfig } from '@server/services/stuck-signals/types';

interface Failure {
  source: 'harness' | 'scheduler';
  event_type: string;
  at: number;
  source_pk: string | null;
}

interface ErrorStormState {
  projectPath: string;
  failures: Failure[];
  raised: boolean;
}

const SUBTYPE = 'error_storm';

// Hardcoded failure set per spec §6.4. Audited list — auto_heal_triggered is
// explicitly excluded (it's a recovery attempt). completion_submitted /
// evaluation_submitted are success events.
const FAILURE_SET = new Set<string>([
  'scheduler.job_failed',
  'harness.session_timeout',
  'harness.evaluator_handoff_stale',
  'harness.planner_orphaned',
  'harness.max_iterations_reached',
  'harness.completion_after_delete',
]);

function isFailure(row: EventRow): row is EventRow & { source: 'harness' | 'scheduler' } {
  if (row.source !== 'harness' && row.source !== 'scheduler') return false;
  return FAILURE_SET.has(`${row.source}.${row.event_type}`);
}

export function createErrorStormDetector(): Detector {
  const state = new Map<string, ErrorStormState>();

  return {
    subtype: SUBTYPE,

    onEvent(row: EventRow, cfg: StuckSignalsConfig): void {
      if (!row.session_id) return;
      if (!isFailure(row)) return;
      const sid = row.session_id;
      const project = row.project_path ?? '';
      const windowMs = cfg.error_storm_window_minutes * 60_000;
      const cutoff = row.created_at - windowMs;

      let s = state.get(sid);
      if (!s) {
        s = { projectPath: project, failures: [], raised: false };
        state.set(sid, s);
      }
      s.projectPath = project || s.projectPath;

      // Append + prune.
      s.failures.push({
        source: row.source as 'harness' | 'scheduler',
        event_type: row.event_type,
        at: row.created_at,
        source_pk: row.source_pk,
      });
      let firstInWindow = 0;
      while (firstInWindow < s.failures.length && s.failures[firstInWindow].at < cutoff) {
        firstInWindow++;
      }
      if (firstInWindow > 0) s.failures.splice(0, firstInWindow);

      // Clear FIRST: aged-out failures dropped us below threshold.
      if (s.raised && s.failures.length < cfg.error_storm_count) {
        clearSignal({ sessionId: sid, subtype: SUBTYPE });
        s.raised = false;
      }

      // Raise / dedup-update.
      if (s.failures.length >= cfg.error_storm_count) {
        const types: Record<string, number> = {};
        for (const f of s.failures) {
          const k = `${f.source}.${f.event_type}`;
          types[k] = (types[k] ?? 0) + 1;
        }
        const recent = [...s.failures]
          .slice(-5)
          .reverse()
          .map((f) => ({
            source: f.source,
            event_type: f.event_type,
            at: f.at,
            source_pk: f.source_pk,
          }));
        raiseSignal({
          sessionId: sid,
          projectPath: s.projectPath,
          subtype: SUBTYPE,
          priority: 'high',
          summary: `Session ${sid} accumulated ${s.failures.length} failure events in ${cfg.error_storm_window_minutes} minutes`,
          details: {
            failure_count: s.failures.length,
            window_minutes: cfg.error_storm_window_minutes,
            failure_types: types,
            recent_failures: recent,
            thresholds: {
              count: cfg.error_storm_count,
              window_minutes: cfg.error_storm_window_minutes,
            },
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
