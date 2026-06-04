// S3 Event Bus — append-only emitter.
//
// Synchronously inserts the row and fans out to bus listeners by manually
// iterating the listener list. We do NOT call bus.emit(...) because Node's
// EventEmitter will re-throw the first synchronous listener error and skip
// the remaining listeners — that would let one buggy subscriber starve all
// others. Manual iteration with try/catch isolates each listener.

import { db } from '@server/database/connection';
import { bus } from '@server/services/event-bus/bus';
import { createLogger } from '@server/utils/logger';

import type { EventRow, NewEvent } from '@server/services/event-bus/types';
import type Database from 'better-sqlite3';

const log = createLogger(import.meta.url);

// Prepared statement is built lazily on first emit, not at module load.
// emit.ts is imported transitively from many server-bootstrap modules
// (e.g. harness-db.ts) before initializeDatabase() has run the events
// migration, so an eager db.prepare(...) would crash at import time.
let insertStmt: Database.Statement<unknown[]> | null = null;
function getInsertStmt(): Database.Statement<unknown[]> {
  if (insertStmt === null) {
    insertStmt = db.prepare(`
      INSERT INTO events (source, event_type, session_id, project_path, source_pk, payload)
      VALUES (?, ?, ?, ?, ?, ?)
      RETURNING id, source, event_type, session_id, project_path, source_pk, payload, created_at
    `);
  }
  return insertStmt;
}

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

/**
 * Insert an event and synchronously fan it out to bus listeners.
 *
 * Throws if the row insert fails (CHECK constraint, DB locked, etc.) so
 * callers can decide whether to swallow or propagate.
 */
export function emitEvent(input: NewEvent): EventRow {
  const payloadJson = input.payload === undefined ? null : JSON.stringify(input.payload);
  const raw = getInsertStmt().get(
    input.source,
    input.event_type,
    input.session_id ?? null,
    input.project_path ?? null,
    input.source_pk ?? null,
    payloadJson
  ) as RawRow;

  const row: EventRow = {
    id: raw.id,
    source: raw.source as EventRow['source'],
    event_type: raw.event_type,
    session_id: raw.session_id,
    project_path: raw.project_path,
    source_pk: raw.source_pk,
    // Round-trip from the persisted JSON so subscribers see exactly what's
    // on disk; falls back to undefined when payload is NULL.
    payload: raw.payload === null ? undefined : (JSON.parse(raw.payload) as unknown),
    created_at: raw.created_at,
  };

  // Manual fan-out with error isolation — a buggy listener cannot starve others.
  for (const listener of bus.listeners('event')) {
    try {
      (listener as (r: EventRow) => void)(row);
    } catch (err) {
      log.warn('event-bus listener threw', { err, source: row.source, type: row.event_type });
    }
  }

  return row;
}
