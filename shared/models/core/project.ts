import { z } from 'zod';

import type { Session } from './session';

// ============================================================================
// PROJECT - Core Domain Model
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
// PROJECT VIEW MODEL - For UI Components
// ============================================================================

/**
 * Project metadata for UI state
 */
export interface ProjectSessionMeta {
  hasMore: boolean;
  totalCount: number;
  lastFetched?: string;
}

/**
 * TaskMaster configuration status
 */
export interface ProjectTaskMasterStatus {
  hasTaskmaster: boolean;
  isConfigured: boolean;
}

/**
 * Extended Project type for UI components
 * Includes runtime state and UI-specific fields
 */
export interface ProjectViewModel extends Project {
  // UI state
  isFavorite?: boolean;
  isStarred?: boolean;
  isVirtual?: boolean; // For virtual AI Master entries

  // Session collections - populated at runtime
  sessions?: Session[];
  cursorSessions?: Session[];
  codexSessions?: Session[];

  // Session loading metadata
  sessionMeta?: ProjectSessionMeta;

  // Feature flags
  tasksEnabled?: boolean;
  taskmaster?: ProjectTaskMasterStatus;

  // Legacy fields for backwards compatibility
  fullPath?: string; // Alias for path
  source?: string; // Where project was discovered from

  // Allow additional properties for extensibility
  [key: string]: unknown;
}

// ============================================================================
// DATABASE MODELS
// ============================================================================

/**
 * Project data as stored in database/backend
 */
export interface ProjectDBRow {
  name: string;
  displayName?: string;
  fullPath?: string;
  path?: string;
  source?: string;
  sessionCount?: number;
  type?: string;
  created_at?: string;
  last_accessed?: string;
}

/**
 * Project data as returned from API (includes sessions)
 */
export interface ProjectAPIResponse extends ProjectDBRow {
  sessions?: Session[];
  cursorSessions?: Session[];
  codexSessions?: Session[];
  sessionMeta?: {
    hasMore: boolean;
    total: number;
  };
}

// ============================================================================
// MAPPING FUNCTIONS
// ============================================================================

/**
 * Convert database row to domain Project
 */
export function toProjectFromDB(row: ProjectDBRow): Project {
  const path = row.path || row.fullPath || '';
  const id = row.name; // Using name as ID for now

  return {
    id,
    name: row.name,
    displayName: row.displayName,
    path,
    type: row.type || 'local',
    created_at: row.created_at || new Date().toISOString(),
    last_accessed: row.last_accessed,
    session_count: row.sessionCount,
  };
}

/**
 * Convert domain Project to ViewModel for UI
 * Optionally accepts API response data to preserve sessions
 */
export function toProjectViewModel(
  project: Project,
  apiData?: ProjectAPIResponse
): ProjectViewModel {
  return {
    ...project,
    // Preserve sessions from API if available, otherwise initialize empty
    sessions: apiData?.sessions || [],
    cursorSessions: apiData?.cursorSessions || [],
    codexSessions: apiData?.codexSessions || [],
    sessionMeta: apiData?.sessionMeta
      ? {
          hasMore: apiData.sessionMeta.hasMore,
          totalCount: apiData.sessionMeta.total,
        }
      : {
          hasMore: false,
          totalCount: 0,
        },
    // Legacy field mapping
    fullPath: project.path,
  };
}

/**
 * Convert ViewModel to API response DTO
 * Strips out UI-only fields
 */
export function toProjectDTO(project: ProjectViewModel): Project {
  const {
    // Remove UI-only fields
    isFavorite,
    isStarred,
    isVirtual,
    sessions,
    cursorSessions,
    codexSessions,
    sessionMeta,
    tasksEnabled,
    taskmaster,
    fullPath,
    source,
    ...coreProject
  } = project;

  return coreProject;
}
