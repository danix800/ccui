// S3 Event Bus — subscribe SDK.
//
// Two-phase delivery:
//   1. Backfill: SELECT events with id > since matching the filters, deliver
//      in id-ASC order, advance cursor to the last delivered row.
//   2. Live: register a bus listener that delivers any row passing the same
//      filters AND with id > cursor, advancing the cursor on each match.
//
// The cursor guarantees no row is delivered twice across the backfill →
// live handoff: a row inserted during backfill with id ≤ cursor was already
// returned by the SELECT; a row inserted with id > cursor lands on the live
// listener (because emitEvent fires bus listeners synchronously after the
// INSERT commits).

import { db } from '@server/database/connection';
import { bus } from '@server/services/event-bus/bus';
import { createLogger } from '@server/utils/logger';

import type {
  EventRow,
  EventSource,
  SubscribeOptions,
  Subscription,
} from '@server/services/event-bus/types';

const log = createLogger(import.meta.url);

type Listener = (row: EventRow) => void | Promise<void>;

interface RawRow {
  id: number;
  source: string;
  event_type: string;
  session_id: string | null;
  project_path: string | null;
  source_pk: string | null;
  payload: string | null;
  created_at: number;
}

function deserialize(raw: RawRow): EventRow {
  return {
    id: raw.id,
    source: raw.source as EventSource,
    event_type: raw.event_type,
    session_id: raw.session_id,
    project_path: raw.project_path,
    source_pk: raw.source_pk,
    payload: raw.payload === null ? undefined : (JSON.parse(raw.payload) as unknown),
    created_at: raw.created_at,
  };
}

function backfill(options: SubscribeOptions, since: number): EventRow[] {
  const where: string[] = ['id > ?'];
  const params: unknown[] = [since];

  if (options.sources && options.sources.length > 0) {
    const placeholders = options.sources.map(() => '?').join(',');
    where.push(`source IN (${placeholders})`);
    params.push(...options.sources);
  }
  if (options.sessionId !== undefined) {
    where.push('session_id = ?');
    params.push(options.sessionId);
  }
  if (options.projectPath !== undefined) {
    where.push('project_path = ?');
    params.push(options.projectPath);
  }

  const sql = `SELECT id, source, event_type, session_id, project_path, source_pk, payload, created_at
               FROM events
               WHERE ${where.join(' AND ')}
               ORDER BY id ASC`;
  const rows = db.prepare(sql).all(...params) as RawRow[];
  return rows.map(deserialize);
}

function matches(row: EventRow, options: SubscribeOptions): boolean {
  if (options.sources && options.sources.length > 0 && !options.sources.includes(row.source)) {
    return false;
  }
  if (options.sessionId !== undefined && row.session_id !== options.sessionId) {
    return false;
  }
  if (options.projectPath !== undefined && row.project_path !== options.projectPath) {
    return false;
  }
  return true;
}

/**
 * Subscribe to event-bus events.
 *
 * - `since`: backfill events with id > since before going live. Omit to skip
 *   backfill and only receive new events. Pass 0 for a full backfill.
 * - `sources` / `sessionId` / `projectPath`: AND-combined filters.
 * - `signal`: an AbortSignal that, when aborted, calls unsubscribe().
 *
 * Returns a Subscription whose `cursor` is the highest event id delivered
 * so far (starts at `since ?? 0`).
 */
export function subscribe(options: SubscribeOptions, callback: Listener): Subscription {
  let cursor = options.since ?? 0;
  let active = true;
  let liveListener: ((row: EventRow) => void) | null = null;

  const safeCall = (row: EventRow): void => {
    try {
      const r = callback(row);
      if (r && typeof (r as Promise<void>).catch === 'function') {
        (r as Promise<void>).catch((err) => {
          log.warn('event-bus subscriber promise rejected', {
            err,
            source: row.source,
            type: row.event_type,
          });
        });
      }
    } catch (err) {
      log.warn('event-bus subscriber threw', {
        err,
        source: row.source,
        type: row.event_type,
      });
    }
  };

  const unsubscribe = (): void => {
    if (!active) return;
    active = false;
    if (liveListener) {
      bus.off('event', liveListener);
      liveListener = null;
    }
  };

  if (options.signal?.aborted) {
    return {
      unsubscribe,
      get cursor() {
        return cursor;
      },
    };
  }

  // Backfill first so the cursor is at the latest historical id before any
  // live event can land on the listener.
  if (options.since !== undefined) {
    const rows = backfill(options, cursor);
    for (const row of rows) {
      cursor = row.id;
      safeCall(row);
    }
  }

  liveListener = (row: EventRow): void => {
    if (!active) return;
    if (row.id <= cursor) return; // already delivered by backfill
    if (!matches(row, options)) return;
    cursor = row.id;
    safeCall(row);
  };
  bus.on('event', liveListener);

  if (options.signal) {
    options.signal.addEventListener('abort', unsubscribe, { once: true });
  }

  return {
    unsubscribe,
    get cursor() {
      return cursor;
    },
  };
}
