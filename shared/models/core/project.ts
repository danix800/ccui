import { z } from 'zod';

import { SessionListItemSchema } from '@shared/models/core/session';

// ============================================================================
// PROJECT - Core Domain Model (legacy, not the API boundary)
// ============================================================================

/**
 * Core Project domain model
 * Used throughout the application as the canonical representation
 */
export const ProjectSchema = z.object({
  // Core identifiers
  id: z.string(),
  name: z.string(),
  displayName: z.string().optional(),
  path: z.string(),

  // Project metadata
  type: z.string(),
  created_at: z.string(),
  last_accessed: z.string().optional(),
  session_count: z.number().optional(),

  // Additional metadata
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export type Project = z.infer<typeof ProjectSchema>;

// ============================================================================
// PROJECT INFO (minimal)
// ============================================================================

export const ProjectInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  type: z.string(),
});

export type ProjectInfo = z.infer<typeof ProjectInfoSchema>;

// ============================================================================
// PROJECT LIST ITEM (UI VIEW MODEL - authoritative API boundary)
// ============================================================================

/**
 * Session loading metadata for UI.
 */
export const ProjectSessionMetaSchema = z
  .object({
    hasMore: z.boolean(),
    totalCount: z.number(),
    lastFetched: z.string().optional(),
  })
  .strict();

export type ProjectSessionMeta = z.infer<typeof ProjectSessionMetaSchema>;

/**
 * TaskMaster metadata snapshot as used in the UI.
 */
export const ProjectTaskMasterMetadataSchema = z
  .object({
    taskCount: z.number(),
    subtaskCount: z.number(),
    completed: z.number(),
    pending: z.number(),
    inProgress: z.number(),
    review: z.number(),
    completionPercentage: z.number(),
    lastModified: z.string(),
    error: z.string().optional(),
  })
  .strict();

export type ProjectTaskMasterMetadata = z.infer<typeof ProjectTaskMasterMetadataSchema>;

export const ProjectTaskMasterInfoSchema = z
  .object({
    hasTaskmaster: z.boolean(),
    hasEssentialFiles: z.boolean(),
    metadata: ProjectTaskMasterMetadataSchema.nullable(),
    status: z.enum(['configured', 'not-configured', 'taskmaster-only', 'error']),
    error: z.string().optional(),
  })
  .strict();

export type ProjectTaskMasterInfo = z.infer<typeof ProjectTaskMasterInfoSchema>;

/**
 * Git status markers for a project.
 * Each flag indicates the presence of files in that state.
 */
export const GitStatusSchema = z
  .object({
    U: z.boolean().optional(), // Untracked files
    M: z.boolean().optional(), // Modified (unstaged)
    A: z.boolean().optional(), // Added/staged
    D: z.boolean().optional(), // Deleted
  })
  .strict();

export type GitStatus = z.infer<typeof GitStatusSchema>;

/**
 * Git information for a project directory.
 */
export const GitInfoSchema = z
  .object({
    branch: z.string(), // Current branch name (e.g. "main", "feature/foo")
    isWorktree: z.boolean(), // Whether this directory is a linked worktree
    markers: GitStatusSchema.optional(), // U/M/A/D change markers
    commitSha: z.string().optional(), // Short commit SHA (e.g. "abc1234")
  })
  .strict();

export type GitInfo = z.infer<typeof GitInfoSchema>;

/**
 * Canonical UI shape for project list rows.
 *
 * Boundary rules:
 * - This is a UI ViewModel, not a discovery DTO and not a DB row.
 * - Server must return exactly this shape (no open objects / spreads at the boundary).
 */
export const ProjectListItemSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    displayName: z.string().optional(),
    path: z.string(),
    type: z.string(),
    created_at: z.string(),
    last_accessed: z.string().optional(),
    sessions: z.array(SessionListItemSchema),
    sessionMeta: ProjectSessionMetaSchema.optional(),
    sessionCount: z.number().optional(),
    totalCostUsd: z.number().optional(),
    taskmaster: ProjectTaskMasterInfoSchema.optional(),
    isVirtual: z.boolean().optional(),
    gitInfo: GitInfoSchema.optional(), // undefined = not a git repo
  })
  .strict();

export type ProjectListItem = z.infer<typeof ProjectListItemSchema>;

// Back-compat alias for existing UI code; new code should prefer ProjectListItem.
export type ProjectViewModel = ProjectListItem;
