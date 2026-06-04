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
 *
 * This file (Task 2.1) defines the types + stub methods. Task 2.2 fills in the
 * SELECT/merge/mapping logic; Task 2.3 wraps with a REST handler.
 */
import { createLogger } from '@server/utils/logger';

const _log = createLogger(import.meta.url);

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

export interface ListFilters {
  project_path?: string;
  status?: UnifiedStatus;
  since?: number; // ms epoch
  limit?: number;
  offset?: number;
}

export const unifiedTaskService = {
  async listAll(_filters: ListFilters): Promise<UnifiedTask[]> {
    return [];
  },
  async getBySession(_session_id: string): Promise<UnifiedTask[]> {
    return [];
  },
  async getByFeatureList(_feature_list_id: string): Promise<UnifiedTask[]> {
    return [];
  },
};
