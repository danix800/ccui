// server/services/conductor/context.ts
//
// S5 §8 — Context Builder.
//
// Builds a ConductorContext from a drained, hydrated batch (all signals
// share session_id per the debouncer's per-session bucket). The context is
// rendered into the triage prompt template; it MUST include enough state for
// the LLM to reason about a stuck session without inventing facts:
//
//   - session_missing  : the target session_id has no row in app_sessions
//                        (deleted/never-existed). Lets the prompt warn the
//                        LLM not to fabricate a recovery plan for a ghost.
//   - recent_events    : last N events from the S3 event bus' events table
//                        for this session (capped via cfg.max_context_events).
//   - fl_snapshot      : if the target session owns a feature_list, the
//                        per-status counts so the LLM knows what's pending.
//   - chat_tail        : last M orchestration messages from this session via
//                        master_messages (capped via cfg.max_context_chat_messages).
//   - bus_snapshot     : a tiny window into bus health for the prompt to
//                        signal "no subscribers, your output won't be heard".
//
// Schema reality (verified against init.sql at implementation time, per the
// plan's Self-Review §3):
//   - The sessions table is `app_sessions` with PK `app_session_id`.
//   - feature_lists.session_id (NOT owner_session_id) is the column linking
//     a feature list to its owning session.
//   - events.created_at is INTEGER epoch ms; we ORDER BY id DESC since the
//     id column is monotone within a process.

import { db } from '@server/database/connection';
import { bus } from '@server/services/event-bus/bus';
import { createLogger } from '@server/utils/logger';

import type { ConductorConfig } from '@server/services/conductor/config';
import type {
  ChatMessage,
  ConductorContext,
  FLSnapshot,
  HydratedSignal,
} from '@server/services/conductor/types';
import type { EventRow, EventSource } from '@server/services/event-bus/types';

const log = createLogger(import.meta.url);

interface AppSessionRow {
  app_session_id: string;
}

interface RawEventRow {
  id: number;
  source: string;
  event_type: string;
  session_id: string | null;
  project_path: string | null;
  source_pk: string | null;
  payload: string | null;
  created_at: number;
}

interface FLRow {
  id: string;
  status: string;
}

interface FLStatRow {
  total: number;
  pending: number;
  in_progress: number;
  completed: number;
  failed: number;
}

interface MasterMessageRow {
  from_session_id: string;
  type: string;
  summary: string | null;
  details: string | null;
  created_at: string | null;
}

function parsePayload(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function loadRecentEvents(session_id: string, cap: number): EventRow[] {
  try {
    const rows = db
      .prepare(
        `SELECT id, source, event_type, session_id, project_path, source_pk, payload, created_at
           FROM events
          WHERE session_id = ?
          ORDER BY id DESC
          LIMIT ?`
      )
      .all(session_id, cap) as RawEventRow[];
    return rows.map((r) => ({
      id: r.id,
      source: r.source as EventSource,
      event_type: r.event_type,
      session_id: r.session_id,
      project_path: r.project_path,
      source_pk: r.source_pk,
      payload: parsePayload(r.payload),
      created_at: r.created_at,
    }));
  } catch (err) {
    log.warn('conductor.context: recent_events lookup failed', { err, session_id });
    return [];
  }
}

function loadFLSnapshot(session_id: string): FLSnapshot | null {
  try {
    const fl = db
      .prepare(
        `SELECT id, COALESCE(status, '') AS status
           FROM feature_lists
          WHERE session_id = ?
            AND deleted_at IS NULL
          ORDER BY created_at DESC
          LIMIT 1`
      )
      .get(session_id) as FLRow | undefined;
    if (!fl) return null;

    const stats = db
      .prepare(
        `SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN status = 'pending'     THEN 1 ELSE 0 END) AS pending,
            SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) AS in_progress,
            SUM(CASE WHEN status = 'completed'   THEN 1 ELSE 0 END) AS completed,
            SUM(CASE WHEN status = 'failed'      THEN 1 ELSE 0 END) AS failed
           FROM feature_items
          WHERE feature_list_id = ?
            AND deleted_at IS NULL`
      )
      .get(fl.id) as FLStatRow | undefined;

    return {
      feature_list_id: fl.id,
      status: fl.status,
      total_items: Number(stats?.total ?? 0),
      pending: Number(stats?.pending ?? 0),
      in_progress: Number(stats?.in_progress ?? 0),
      completed: Number(stats?.completed ?? 0),
      failed: Number(stats?.failed ?? 0),
    };
  } catch (err) {
    log.warn('conductor.context: fl_snapshot lookup failed', { err, session_id });
    return null;
  }
}

function loadChatTail(session_id: string, cap: number): ChatMessage[] {
  try {
    const rows = db
      .prepare(
        `SELECT from_session_id, type, summary, details, created_at
           FROM master_messages
          WHERE from_session_id = ?
          ORDER BY id DESC
          LIMIT ?`
      )
      .all(session_id, cap) as MasterMessageRow[];
    // Master messages are orchestration events, not raw chat. Project them
    // into the ChatMessage shape with role='system' so the prompt can render
    // them uniformly. (Real chat indexing lives in message_index, but that's
    // FTS-only and would require per-session JSONL path lookup; this is the
    // honest fit for the data we already have at the orchestration layer.)
    return rows.map<ChatMessage>((r) => {
      const ts = r.created_at ? Date.parse(r.created_at) : null;
      return {
        role: 'system',
        ts: ts !== null && !Number.isNaN(ts) ? ts : null,
        text: `[${r.type}] ${r.summary ?? ''}`,
      };
    });
  } catch (err) {
    log.warn('conductor.context: chat_tail lookup failed', { err, session_id });
    return [];
  }
}

function sessionExists(session_id: string): boolean {
  try {
    const row = db
      .prepare('SELECT app_session_id FROM app_sessions WHERE app_session_id = ?')
      .get(session_id) as AppSessionRow | undefined;
    return row !== undefined;
  } catch (err) {
    log.warn('conductor.context: sessionExists lookup failed', { err, session_id });
    // Defensive: if the lookup itself blew up we treat the session as
    // present so we don't poison the prompt with a false "missing" warning.
    return true;
  }
}

/**
 * Build a ConductorContext for the given hydrated batch.
 *
 * Contract:
 *   - All members of `batch` MUST share the same session_id (the debouncer
 *     guarantees this; we use the first member's session_id/project_path).
 *   - Returns even when batch is empty (defensive) — caller is responsible
 *     for not invoking us with an empty batch in the happy path.
 */
export async function buildContext(
  batch: readonly HydratedSignal[],
  cfg: ConductorConfig
): Promise<ConductorContext> {
  const first = batch[0];
  const target_session_id = first?.session_id ?? '';
  const target_project_path = first?.project_path ?? '';

  const recent_events = target_session_id
    ? loadRecentEvents(target_session_id, cfg.max_context_events)
    : [];
  const fl_snapshot = target_session_id ? loadFLSnapshot(target_session_id) : null;
  const chat_tail = target_session_id
    ? loadChatTail(target_session_id, cfg.max_context_chat_messages)
    : [];
  const session_missing = target_session_id ? !sessionExists(target_session_id) : true;

  return {
    batch: [...batch],
    target_session_id,
    target_project_path,
    recent_events,
    fl_snapshot,
    chat_tail,
    bus_snapshot: {
      subscriber_count: bus.listenerCount('event'),
      recent_events_count: recent_events.length,
    },
    session_missing,
  };
}
