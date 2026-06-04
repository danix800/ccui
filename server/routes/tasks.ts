/**
 * Unified Task Layer (S1 Task 2.3) — REST endpoint.
 *
 * GET /api/tasks
 *   Query params:
 *     project_path — filter by project
 *     session_id   — filter by session (uses unifiedTaskService.getBySession)
 *     status       — filter by UnifiedStatus
 *     since        — ms epoch lower bound on updated_at
 *     limit, offset — pagination
 *   Response: { tasks: UnifiedTask[] }
 */
import express from 'express';

import { unifiedTaskService } from '@server/services/unified-task-service';
import { createLogger } from '@server/utils/logger';

import type {
  ListFilters,
  UnifiedStatus,
  UnifiedTask,
} from '@server/services/unified-task-service';
import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);

const router = express.Router();

const VALID_STATUSES: ReadonlySet<UnifiedStatus> = new Set([
  'pending',
  'in_progress',
  'completed',
  'abandoned',
  'failed',
]);

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}
function asNumber(v: unknown): number | undefined {
  if (typeof v !== 'string') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const project_path = asString(req.query.project_path);
    const session_id = asString(req.query.session_id);
    const feature_list_id = asString(req.query.feature_list_id);
    const statusRaw = asString(req.query.status);
    const status =
      statusRaw && VALID_STATUSES.has(statusRaw as UnifiedStatus)
        ? (statusRaw as UnifiedStatus)
        : undefined;
    const since = asNumber(req.query.since);
    const limit = asNumber(req.query.limit);
    const offset = asNumber(req.query.offset);

    let tasks: UnifiedTask[];
    if (session_id) {
      tasks = await unifiedTaskService.getBySession(session_id);
      const post: ListFilters = { project_path, status, since, limit, offset };
      tasks = filterAndSlice(tasks, post);
    } else if (feature_list_id) {
      tasks = await unifiedTaskService.getByFeatureList(feature_list_id);
      tasks = filterAndSlice(tasks, { status, since, limit, offset });
    } else {
      tasks = await unifiedTaskService.listAll({
        project_path,
        status,
        since,
        limit,
        offset,
      });
    }
    res.json({ tasks });
  } catch (err) {
    log.error('GET /api/tasks failed', { err });
    res.status(500).json({ error: (err as Error).message ?? 'unknown error' });
  }
});

function filterAndSlice(rows: UnifiedTask[], f: ListFilters): UnifiedTask[] {
  let out = rows;
  if (f.project_path) out = out.filter((r) => r.project_path === f.project_path);
  if (f.status) out = out.filter((r) => r.status === f.status);
  if (f.since !== undefined) out = out.filter((r) => r.updated_at >= (f.since as number));
  const offset = f.offset ?? 0;
  const end = f.limit !== undefined ? offset + f.limit : undefined;
  return out.slice(offset, end);
}

export default router;
