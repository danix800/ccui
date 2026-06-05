// server/services/inbox/snapshot.ts
//
// S6 spec §3.4 + §5.4 — single SQLite read for the per-user active
// snapshot. All REST + WS paths funnel through this helper so the
// shape is identical everywhere.

import { db as defaultDb } from '@server/database/db';
import { createLogger } from '@server/utils/logger';

import type {
  InboxItem,
  InboxSeverityEffective,
  InboxSeverityRaw,
  InboxSnapshot,
  InboxStatus,
} from '@/types/inbox';
import type Database from 'better-sqlite3';

const log = createLogger(import.meta.url);

let dbRef: Database.Database = defaultDb;

/** TEST-ONLY: substitute a fresh in-memory DB for assertions. */
export function __test_setDbForSnapshot(d: Database.Database): void {
  dbRef = d;
}

interface MmRow {
  id: number;
  type: string;
  priority: string;
  summary: string;
  details: string;
  suggested_target: string | null;
  status: string;
  handled_by: string | null;
  handled_at: string | null;
  created_at: string;
}

interface DetailsShape {
  recommended_action?: string;
  severity?: InboxSeverityRaw | string;
  target_session_id?: string;
  source_signal_id?: number;
  batch_size?: number;
  rationale?: string;
  next_steps?: Array<{ step: string; owner: string; urgency: string }>;
}

function mapSeverity(raw: string | undefined, priority: string): InboxSeverityEffective {
  if (priority === 'urgent') return 'critical';
  switch (raw) {
    case 'low':
      return 'low';
    case 'normal':
      return 'medium';
    case 'high':
      return 'high';
    case 'critical':
      return 'critical';
    default:
      return 'medium';
  }
}

function parseDetails(raw: string | null): DetailsShape {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    return (typeof v === 'object' && v !== null ? v : {}) as DetailsShape;
  } catch (err) {
    log.warn('inbox.snapshot: malformed details JSON', { err });
    return {};
  }
}

const ACTIVE_QUERY = `
  SELECT id, type, priority, summary, details, suggested_target, status,
         handled_by, handled_at, created_at
  FROM master_messages
  WHERE type LIKE 'triage:%'
    AND status IN ('pending', 'processing')
  ORDER BY created_at DESC, id DESC
`;

const USER_LAST_VISITED_QUERY = `SELECT inbox_last_visited_at FROM users WHERE id = ?`;

const SESSION_EXISTS_QUERY = (placeholders: string): string =>
  `SELECT app_session_id FROM app_sessions WHERE app_session_id IN (${placeholders})`;

function rowToItem(
  row: MmRow,
  lastVisitedMs: number | null,
  existingTargets: Set<string>
): InboxItem {
  const d = parseDetails(row.details);
  const target = d.target_session_id ?? row.suggested_target ?? '';
  const severity_raw = (d.severity ?? row.priority) as InboxSeverityRaw;
  const created_at_ms = Date.parse(`${row.created_at}Z`.replace(/Z+$/, 'Z'));
  const is_unread = lastVisitedMs === null || created_at_ms > lastVisitedMs;
  return {
    id: row.id,
    type: row.type,
    recommended_action: d.recommended_action ?? row.type.replace(/^triage:/, ''),
    severity_raw,
    severity_effective: mapSeverity(d.severity, row.priority),
    priority: row.priority,
    summary: row.summary,
    rationale: d.rationale ?? '',
    next_steps: d.next_steps ?? [],
    target_session_id: target,
    target_session_exists: target.length > 0 && existingTargets.has(target),
    source_signal_id: d.source_signal_id ?? 0,
    batch_size: d.batch_size ?? 1,
    status: row.status as InboxStatus,
    handled_by: row.handled_by,
    handled_at: row.handled_at,
    created_at: row.created_at,
    created_at_ms,
    is_unread,
  };
}

export function buildInboxSnapshotForUser(userId: number, version: number = 0): InboxSnapshot {
  const rows = dbRef.prepare(ACTIVE_QUERY).all() as MmRow[];
  const userRow = dbRef.prepare(USER_LAST_VISITED_QUERY).get(userId) as
    | { inbox_last_visited_at: number | null }
    | undefined;
  const lastVisitedMs = userRow?.inbox_last_visited_at ?? null;

  const targets = Array.from(
    new Set(
      rows
        .map((r) => {
          const d = parseDetails(r.details);
          return d.target_session_id ?? r.suggested_target ?? '';
        })
        .filter((t) => t.length > 0)
    )
  );

  const existing = new Set<string>();
  if (targets.length > 0) {
    const placeholders = targets.map(() => '?').join(', ');
    const found = dbRef.prepare(SESSION_EXISTS_QUERY(placeholders)).all(...targets) as Array<{
      app_session_id: string;
    }>;
    for (const r of found) existing.add(r.app_session_id);
  }

  const items = rows.map((r) => rowToItem(r, lastVisitedMs, existing));
  const unread_count = items.reduce((acc, it) => acc + (it.is_unread ? 1 : 0), 0);
  return {
    version,
    fetched_at: Date.now(),
    unread_count,
    items,
  };
}

// --- history page (status ∈ {handled,dismissed}) -----------------

export interface InboxHistoryPage {
  items: InboxItem[];
  next_cursor: string | null;
}

const HISTORY_QUERY_FIRST = `
  SELECT id, type, priority, summary, details, suggested_target, status,
         handled_by, handled_at, created_at
  FROM master_messages
  WHERE type LIKE 'triage:%'
    AND status IN ('handled', 'dismissed')
  ORDER BY id DESC
  LIMIT ?
`;

const HISTORY_QUERY_CURSOR = `
  SELECT id, type, priority, summary, details, suggested_target, status,
         handled_by, handled_at, created_at
  FROM master_messages
  WHERE type LIKE 'triage:%'
    AND status IN ('handled', 'dismissed')
    AND id < ?
  ORDER BY id DESC
  LIMIT ?
`;

export function queryInboxHistoryPage(
  userId: number,
  cursor: number | null,
  limit: number
): InboxHistoryPage {
  const safeLimit = Math.max(1, Math.min(limit, 100));
  const rows = (
    cursor === null
      ? dbRef.prepare(HISTORY_QUERY_FIRST).all(safeLimit)
      : dbRef.prepare(HISTORY_QUERY_CURSOR).all(cursor, safeLimit)
  ) as MmRow[];

  const userRow = dbRef.prepare(USER_LAST_VISITED_QUERY).get(userId) as
    | { inbox_last_visited_at: number | null }
    | undefined;
  const lastVisitedMs = userRow?.inbox_last_visited_at ?? null;

  const targets = Array.from(
    new Set(
      rows
        .map((r) => {
          const d = parseDetails(r.details);
          return d.target_session_id ?? r.suggested_target ?? '';
        })
        .filter((t) => t.length > 0)
    )
  );
  const existing = new Set<string>();
  if (targets.length > 0) {
    const placeholders = targets.map(() => '?').join(', ');
    const found = dbRef.prepare(SESSION_EXISTS_QUERY(placeholders)).all(...targets) as Array<{
      app_session_id: string;
    }>;
    for (const r of found) existing.add(r.app_session_id);
  }

  const items = rows.map((r) => rowToItem(r, lastVisitedMs, existing));
  const next_cursor = items.length < safeLimit ? null : String(items[items.length - 1]?.id ?? '');
  return { items, next_cursor };
}
