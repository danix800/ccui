/**
 * Unified Task Service (S1) — read-only aggregation across three task sources:
 *
 * 1. `feature_items`   — PGE Planner/Generator items (harness)
 * 2. `session_tasks`   — TodoWrite frames captured per session (Phase 1 / S0)
 * 3. `job_runs`        — Scheduler-fired job runs (transient task records)
 *
 * Per R-2 (2026-06-04): all three tables live in the same `auth.db` connection,
 * so a SQL UNION VIEW was viable but we chose a TS service for type-safe status
 * mapping across heterogeneous source enums and time formats.
 */
import { db } from '@server/database/connection';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

export type UnifiedOrigin = 'pge' | 'session' | 'scheduled';
export type UnifiedStatus = 'pending' | 'in_progress' | 'completed' | 'abandoned' | 'failed';
export type UnifiedSourceTable = 'feature_items' | 'session_tasks' | 'job_runs';

export interface UnifiedTask {
  origin: UnifiedOrigin;
  id: string;
  session_id: string | null;
  project_path: string;
  content: string;
  status: UnifiedStatus;
  source_table: UnifiedSourceTable;
  created_at: number; // ms epoch
  updated_at: number; // ms epoch
  raw_ref: { table: UnifiedSourceTable; pk: string };
}

/**
 * Canonical string encoding of a UnifiedTask for cross-module reference.
 *
 * Format: `<origin>:<raw_ref.table>:<raw_ref.pk>`
 *
 * Downstream consumers (S5b Hub Agent, S6 Triage Inbox) MUST use this
 * helper rather than constructing the string themselves — keeping the
 * format in one place is the only thing that lets us evolve it later
 * without scattering string surgery across the codebase.
 *
 * Throws on empty `raw_ref.table` or empty `raw_ref.pk` to surface
 * programmer errors loudly (the field is required by the UnifiedTask
 * interface; any empty value indicates a bug in the loader).
 */
export function taskRefString(task: UnifiedTask): string {
  if (!task.raw_ref || !task.raw_ref.table || !task.raw_ref.pk) {
    throw new Error(`taskRefString: empty raw_ref on task origin=${task.origin} id=${task.id}`);
  }
  return `${task.origin}:${task.raw_ref.table}:${task.raw_ref.pk}`;
}

export interface ListFilters {
  project_path?: string;
  status?: UnifiedStatus;
  since?: number; // ms epoch
  limit?: number;
  offset?: number;
}

// ---- Status mapping per R-3 (2026-06-04) ---------------------------------

function mapFeatureItemStatus(raw: string | null | undefined): UnifiedStatus {
  // feature_items in this codebase only ever holds pending/in_progress/completed.
  // Defensive fallback: anything else → abandoned (so unknown states surface
  // but don't crash filtering).
  switch (raw) {
    case 'pending':
    case 'in_progress':
    case 'completed':
      return raw;
    default:
      return 'abandoned';
  }
}

function mapJobRunStatus(raw: string): UnifiedStatus {
  // job_runs.status CHECK: running | completed | failed | skipped
  switch (raw) {
    case 'running':
      return 'in_progress';
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    case 'skipped':
      return 'abandoned';
    default:
      return 'abandoned';
  }
}

function mapSessionTaskStatus(raw: string): UnifiedStatus {
  // session_tasks.status CHECK: pending | in_progress | completed | abandoned
  switch (raw) {
    case 'pending':
    case 'in_progress':
    case 'completed':
    case 'abandoned':
      return raw;
    default:
      return 'abandoned';
  }
}

// ---- Time coercion --------------------------------------------------------

function datetimeStringToMs(s: string | null | undefined): number {
  if (!s) return 0;
  // SQLite datetime('now') yields "YYYY-MM-DD HH:MM:SS" in UTC. Date.parse
  // accepts ISO-style with 'T' separator; replace space → 'T' and append 'Z'.
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)
    ? s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z')
    : s;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

// ---- Row → UnifiedTask mappers --------------------------------------------

interface FeatureItemRow {
  id: string;
  feature_list_id: string;
  name: string;
  description: string | null;
  status: string | null;
  created_at: string | null;
  updated_at: string | null;
  session_id: string | null;
  project_path: string | null;
}

function featureItemToUnified(row: FeatureItemRow): UnifiedTask {
  const content = row.description ? `${row.name}: ${row.description}` : row.name;
  const created = datetimeStringToMs(row.created_at);
  const updated = datetimeStringToMs(row.updated_at) || created;
  return {
    origin: 'pge',
    id: row.id,
    session_id: row.session_id ?? null,
    project_path: row.project_path ?? '',
    content,
    status: mapFeatureItemStatus(row.status),
    source_table: 'feature_items',
    created_at: created,
    updated_at: updated,
    raw_ref: { table: 'feature_items', pk: row.id },
  };
}

interface SessionTaskRow {
  id: string;
  session_id: string;
  project_path: string;
  content: string;
  status: string;
  created_at: number;
  updated_at: number;
}

function sessionTaskToUnified(row: SessionTaskRow): UnifiedTask {
  return {
    origin: 'session',
    id: row.id,
    session_id: row.session_id,
    project_path: row.project_path,
    content: row.content,
    status: mapSessionTaskStatus(row.status),
    source_table: 'session_tasks',
    created_at: row.created_at,
    updated_at: row.updated_at,
    raw_ref: { table: 'session_tasks', pk: row.id },
  };
}

interface JobRunRow {
  id: string;
  job_id: string;
  status: string;
  session_id: string | null;
  fired_at: string;
  completed_at: string | null;
  created_at: string;
  project_path: string;
  job_name: string;
  job_prompt: string;
}

function jobRunToUnified(row: JobRunRow): UnifiedTask {
  const created = datetimeStringToMs(row.fired_at) || datetimeStringToMs(row.created_at);
  const updated = datetimeStringToMs(row.completed_at) || created;
  // Job runs don't carry their own "task content" — surface job name + prompt
  // preview so consumers have something human-readable.
  const promptPreview =
    row.job_prompt.length > 80 ? row.job_prompt.slice(0, 77) + '...' : row.job_prompt;
  const content = `[scheduled:${row.job_name}] ${promptPreview}`;
  return {
    origin: 'scheduled',
    id: row.id,
    session_id: row.session_id ?? null,
    project_path: row.project_path,
    content,
    status: mapJobRunStatus(row.status),
    source_table: 'job_runs',
    created_at: created,
    updated_at: updated,
    raw_ref: { table: 'job_runs', pk: row.id },
  };
}

// ---- Source loaders -------------------------------------------------------

interface SourceQuery {
  project_path?: string;
  session_id?: string;
  feature_list_id?: string;
  since?: number;
}

function loadFeatureItems(q: SourceQuery): UnifiedTask[] {
  const wheres: string[] = ['fi.deleted_at IS NULL'];
  const params: unknown[] = [];
  if (q.project_path) {
    wheres.push('fl.project_path = ?');
    params.push(q.project_path);
  }
  if (q.session_id) {
    wheres.push('fl.session_id = ?');
    params.push(q.session_id);
  }
  if (q.feature_list_id) {
    wheres.push('fi.feature_list_id = ?');
    params.push(q.feature_list_id);
  }
  if (q.since !== undefined) {
    // feature_items.updated_at is a datetime string; compare via strftime.
    wheres.push(
      "COALESCE(strftime('%s', fi.updated_at), strftime('%s', fi.created_at), '0') * 1000 >= ?"
    );
    params.push(q.since);
  }
  const sql = `
    SELECT
      fi.id, fi.feature_list_id, fi.name, fi.description, fi.status,
      fi.created_at, fi.updated_at,
      fl.session_id, fl.project_path
    FROM feature_items fi
    JOIN feature_lists fl ON fl.id = fi.feature_list_id
    WHERE ${wheres.join(' AND ')}
  `;
  const rows = db.prepare(sql).all(...params) as FeatureItemRow[];
  return rows.map(featureItemToUnified);
}

function loadSessionTasks(q: SourceQuery): UnifiedTask[] {
  if (q.feature_list_id) return []; // not applicable
  const wheres: string[] = [];
  const params: unknown[] = [];
  if (q.project_path) {
    wheres.push('project_path = ?');
    params.push(q.project_path);
  }
  if (q.session_id) {
    wheres.push('session_id = ?');
    params.push(q.session_id);
  }
  if (q.since !== undefined) {
    wheres.push('updated_at >= ?');
    params.push(q.since);
  }
  const whereClause = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
  const sql = `
    SELECT id, session_id, project_path, content, status, created_at, updated_at
    FROM session_tasks
    ${whereClause}
  `;
  const rows = db.prepare(sql).all(...params) as SessionTaskRow[];
  return rows.map(sessionTaskToUnified);
}

function loadJobRuns(q: SourceQuery): UnifiedTask[] {
  if (q.feature_list_id) return []; // not applicable
  const wheres: string[] = [];
  const params: unknown[] = [];
  if (q.project_path) {
    wheres.push('sj.project_path = ?');
    params.push(q.project_path);
  }
  if (q.session_id) {
    wheres.push('jr.session_id = ?');
    params.push(q.session_id);
  }
  if (q.since !== undefined) {
    wheres.push(
      "COALESCE(strftime('%s', jr.completed_at), strftime('%s', jr.fired_at), strftime('%s', jr.created_at), '0') * 1000 >= ?"
    );
    params.push(q.since);
  }
  const whereClause = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
  const sql = `
    SELECT
      jr.id, jr.job_id, jr.status, jr.session_id,
      jr.fired_at, jr.completed_at, jr.created_at,
      sj.project_path, sj.name AS job_name, sj.prompt AS job_prompt
    FROM job_runs jr
    JOIN scheduled_jobs sj ON sj.id = jr.job_id
    ${whereClause}
  `;
  const rows = db.prepare(sql).all(...params) as JobRunRow[];
  return rows.map(jobRunToUnified);
}

// ---- Public API -----------------------------------------------------------

function applyPostFilters(rows: UnifiedTask[], filters: ListFilters): UnifiedTask[] {
  let out = rows;
  if (filters.status) {
    out = out.filter((r) => r.status === filters.status);
  }
  // Stable ordering: newest first by updated_at; ties broken by id ASC.
  out.sort((a, b) => {
    if (a.updated_at !== b.updated_at) return b.updated_at - a.updated_at;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const offset = filters.offset ?? 0;
  const end = filters.limit !== undefined ? offset + filters.limit : undefined;
  return out.slice(offset, end);
}

export const unifiedTaskService = {
  async listAll(filters: ListFilters): Promise<UnifiedTask[]> {
    const q: SourceQuery = {
      project_path: filters.project_path,
      since: filters.since,
    };
    try {
      const rows = [...loadFeatureItems(q), ...loadSessionTasks(q), ...loadJobRuns(q)];
      return applyPostFilters(rows, filters);
    } catch (err) {
      log.error('listAll failed', { err });
      throw err;
    }
  },

  async getBySession(session_id: string): Promise<UnifiedTask[]> {
    if (!session_id) return [];
    const q: SourceQuery = { session_id };
    const rows = [...loadFeatureItems(q), ...loadSessionTasks(q), ...loadJobRuns(q)];
    return applyPostFilters(rows, {});
  },

  async getByFeatureList(feature_list_id: string): Promise<UnifiedTask[]> {
    if (!feature_list_id) return [];
    const rows = loadFeatureItems({ feature_list_id });
    return applyPostFilters(rows, {});
  },
};
