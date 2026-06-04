// server/services/stuck-signals/sink.ts
//
// S4 — UPSERT-by-(from_session_id, type='stuck_signal:<subtype>') against
// master_messages. INSERT path goes through masterMessagesDb.createMessage so
// the S3 hook fires `message_created`. UPDATE path uses raw SQL so a same-
// status touch does NOT emit `message_status_changed` (would re-trigger
// listeners and pollute the bus). Clear goes through markHandled so the S3
// hook fires `message_status_changed` and inbox listeners refresh.
//
// All paths swallow SQL exceptions: detectors call us from an event-bus
// callback, and per S3 §7.3 / spec §9 we MUST NOT poison the source emit
// path. A lost stuck signal is acceptable; a poisoned bus is not.

import { db } from '@server/database/connection';
import { masterMessagesDb } from '@server/database/master-messages';
import { createLogger } from '@server/utils/logger';

import type { RaiseInput, ClearInput, Subtype } from '@server/services/stuck-signals/types';

const log = createLogger(import.meta.url);

interface PendingRow {
  id: number;
  details: string | null;
}

function findPending(sessionId: string, subtype: Subtype): PendingRow | undefined {
  const fullType = `stuck_signal:${subtype}`;
  return db
    .prepare(
      `SELECT id, details FROM master_messages
       WHERE from_session_id = ? AND type = ? AND status = 'pending'
       ORDER BY id DESC LIMIT 1`
    )
    .get(sessionId, fullType) as PendingRow | undefined;
}

export function raiseSignal(input: RaiseInput): void {
  try {
    const existing = findPending(input.sessionId, input.subtype);
    const now = Date.now();

    if (existing) {
      const prev =
        existing.details !== null ? (JSON.parse(existing.details) as Record<string, unknown>) : {};
      const merged = {
        ...input.details,
        first_observed_at: (prev.first_observed_at as number | undefined) ?? now,
        last_observed_at: now,
        tick_count: ((prev.tick_count as number | undefined) ?? 0) + 1,
      };
      db.prepare(
        `UPDATE master_messages
         SET summary = ?, details = ?
         WHERE id = ?`
      ).run(input.summary, JSON.stringify(merged), existing.id);
      // No S3 emit by design — status unchanged.
      return;
    }

    masterMessagesDb.createMessage(
      input.sessionId,
      input.projectPath,
      `stuck_signal:${input.subtype}`,
      input.summary,
      {
        priority: input.priority,
        details: {
          ...input.details,
          first_observed_at: now,
          last_observed_at: now,
          tick_count: 1,
        },
      }
    );
    // createMessage internally emits messages.message_created.
  } catch (err) {
    log.warn('stuck-signals raiseSignal failed (swallowed)', {
      err,
      sessionId: input.sessionId,
      subtype: input.subtype,
    });
  }
}

export function clearSignal(input: ClearInput): void {
  try {
    const existing = findPending(input.sessionId, input.subtype);
    if (!existing) return;
    masterMessagesDb.markHandled(existing.id, 'stuck-signal-detector', 'recovered');
    // markHandled internally emits messages.message_status_changed.
  } catch (err) {
    log.warn('stuck-signals clearSignal failed (swallowed)', {
      err,
      sessionId: input.sessionId,
      subtype: input.subtype,
    });
  }
}
