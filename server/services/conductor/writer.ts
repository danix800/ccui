// server/services/conductor/writer.ts
//
// S5 §10 — write the validated TriagePayload to master_messages via the
// existing createMessage helper (no schema migration). Provenance is packed
// into details: source='conductor', source_signal_id, source_signal_hash,
// batch_size, triaged_at, plus echoed payload fields.
//
// §16 — high-volume warning: after a successful INSERT, count triage:* rows
// in the last hour. If > MAX_PER_HOUR, log.warn. The count query is wrapped
// in the same try/catch as the INSERT so a count failure NEVER blocks the
// write. Threshold is hardcoded for MVP; TODO: promote to
// conductor.warn_threshold knob when needed.

import { db } from '@server/database/connection';
import { masterMessagesDb } from '@server/database/master-messages';
import { createLogger } from '@server/utils/logger';

import type { HydratedSignal, TriagePayload } from '@server/services/conductor/types';

const log = createLogger(import.meta.url);

// AI Master project path the inbox queries against. Hardcoded per spec §10.
const CONDUCTOR_SESSION_SENTINEL = '__conductor__';
const CONDUCTOR_PROJECT_PATH = '/Users/dingfei/Sources/claudecodeui/.claude-code-ui/ai-master';

// TODO: promote to conductor.warn_threshold when needed (spec §16).
const MAX_PER_HOUR = 20;

export function writeTriage(
  payload: TriagePayload,
  source_signal_hash: string,
  batch: readonly HydratedSignal[]
): number | null {
  try {
    const result = masterMessagesDb.createMessage(
      CONDUCTOR_SESSION_SENTINEL,
      CONDUCTOR_PROJECT_PATH,
      `triage:${payload.recommended_action}`,
      payload.rationale.slice(0, 200),
      {
        priority: payload.severity,
        suggestedTarget: payload.target_session_id,
        details: {
          source: 'conductor',
          source_signal_id: payload.source_signal_id,
          source_signal_hash,
          batch_size: batch.length,
          triaged_at: new Date().toISOString(),
          severity: payload.severity,
          recommended_action: payload.recommended_action,
          target_session_id: payload.target_session_id,
          rationale: payload.rationale,
          next_steps: payload.next_steps,
        },
      }
    );
    const id = Number(result.id);

    // Post-insert count — wrapped INSIDE this try so a count failure cannot
    // block the write. log.warn-only; never throws onward.
    try {
      const countRow = db
        .prepare(
          "SELECT count(*) AS n FROM master_messages WHERE type LIKE 'triage:%' AND created_at > datetime('now','-1 hour')"
        )
        .get() as { n: number } | undefined;
      const n = countRow?.n ?? 0;
      if (n > MAX_PER_HOUR) {
        log.warn('conductor.high_volume', { count_last_hour: n, threshold: MAX_PER_HOUR });
      }
    } catch (err) {
      log.warn('conductor.writer: high-volume count failed (ignored)', { err });
    }

    return id;
  } catch (err) {
    log.warn('conductor.writer: createMessage failed', {
      err,
      source_signal_id: payload.source_signal_id,
    });
    return null;
  }
}
