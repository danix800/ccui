/**
 * S3 Event Bus (Task 3.1) — GET /api/events read endpoint.
 *
 * Query params:
 *   sources       — comma-separated subset of the 6 EventSource enums
 *   session_id    — exact-match filter on events.session_id
 *   project_path  — exact-match filter on events.project_path
 *   since         — integer; returns rows with id > since
 *   until         — integer; returns rows with id <= until
 *   limit         — default 100, max 1000
 *   offset        — default 0
 *
 * Response: { events: EventRow[], next_cursor: number, has_more: boolean }
 *
 * `payload` is parsed JSON in the response (not the raw TEXT column).
 *
 * Auth: mounted with `authenticateToken` middleware in server/index/api-routes.ts.
 */
import express from 'express';

import { db } from '@server/database/connection';
import { EVENT_SOURCES } from '@server/services/event-bus';
import { createLogger } from '@server/utils/logger';

import type { EventSource } from '@server/services/event-bus';
import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);

const router = express.Router();

const VALID_SOURCES = new Set<EventSource>(EVENT_SOURCES);
const MAX_LIMIT = 1000;
const DEFAULT_LIMIT = 100;

interface PersistedRow {
  id: number;
  source: string;
  event_type: string;
  session_id: string | null;
  project_path: string | null;
  source_pk: string | null;
  payload: string | null;
  created_at: number;
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

/**
 * Parse a query string into a non-negative integer. Returns `null` for
 * invalid input (negative, NaN, non-string), or `undefined` if absent.
 * `max`, when supplied, treats anything above the bound as invalid (`null`).
 */
function parseNonNegInt(v: unknown, max?: number): number | null | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || v.length === 0) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) return null;
  if (max !== undefined && n > max) return null;
  return n;
}

router.get('/', (req: Request, res: Response): void => {
  try {
    // sources (optional, comma-separated)
    const sourcesRaw = req.query.sources;
    let sources: EventSource[] | undefined;
    if (typeof sourcesRaw === 'string' && sourcesRaw.length > 0) {
      const parts = sourcesRaw.split(',').map((s) => s.trim());
      for (const s of parts) {
        if (!VALID_SOURCES.has(s as EventSource)) {
          res.status(400).json({ error: `invalid source: ${s}` });
          return;
        }
      }
      sources = parts as EventSource[];
    }

    const sessionId =
      typeof req.query.session_id === 'string' && req.query.session_id.length > 0
        ? req.query.session_id
        : undefined;
    const projectPath =
      typeof req.query.project_path === 'string' && req.query.project_path.length > 0
        ? req.query.project_path
        : undefined;

    const since = parseNonNegInt(req.query.since);
    if (since === null) {
      res.status(400).json({ error: 'since must be a non-negative integer' });
      return;
    }
    const until = parseNonNegInt(req.query.until);
    if (until === null) {
      res.status(400).json({ error: 'until must be a non-negative integer' });
      return;
    }

    const limitParsed = parseNonNegInt(req.query.limit, MAX_LIMIT);
    if (limitParsed === null) {
      res.status(400).json({ error: `limit must be an integer in [0, ${MAX_LIMIT}]` });
      return;
    }
    const limit = limitParsed ?? DEFAULT_LIMIT;

    const offsetParsed = parseNonNegInt(req.query.offset);
    if (offsetParsed === null) {
      res.status(400).json({ error: 'offset must be a non-negative integer' });
      return;
    }
    const offset = offsetParsed ?? 0;

    const where: string[] = [];
    const params: (string | number)[] = [];
    if (since !== undefined) {
      where.push('id > ?');
      params.push(since);
    }
    if (until !== undefined) {
      where.push('id <= ?');
      params.push(until);
    }
    if (sources && sources.length > 0) {
      where.push(`source IN (${sources.map(() => '?').join(',')})`);
      params.push(...sources);
    }
    if (sessionId !== undefined) {
      where.push('session_id = ?');
      params.push(sessionId);
    }
    if (projectPath !== undefined) {
      where.push('project_path = ?');
      params.push(projectPath);
    }

    const sql =
      'SELECT * FROM events' +
      (where.length ? ` WHERE ${where.join(' AND ')}` : '') +
      ' ORDER BY id ASC LIMIT ? OFFSET ?';
    const finalParams: (string | number)[] = [...params, limit, offset];

    const rows = db.prepare(sql).all(...finalParams) as PersistedRow[];

    const events = rows.map((r) => ({
      ...r,
      payload: r.payload === null ? null : safeParse(r.payload),
    }));

    const next_cursor = events.length > 0 ? events[events.length - 1].id : (since ?? 0);
    const has_more = events.length === limit && limit > 0;

    res.json({ events, next_cursor, has_more });
  } catch (err) {
    log.error('GET /api/events failed', { err: err as Error });
    res.status(500).json({ error: 'internal error' });
  }
});

export default router;
