/**
 * TaskMaster Type Definitions
 *
 * This file contains all TypeScript interfaces and types specific to the TaskMaster feature.
 * These types define the data structures for tasks, filtering, and configuration.
 */

import type { UnknownRecord } from '../../../shared/models/core/common.js';

/**
 * TaskMaster task status
 */
export type TaskMasterTaskStatus =
  | 'pending'
  | 'in-progress'
  | 'done'
  | 'blocked'
  | 'deferred'
  | 'cancelled'
  | 'review'
  | 'todo';

/**
 * TaskMaster priority levels
 */
export type TaskMasterPriority = 'low' | 'medium' | 'high';

/**
 * TaskMaster task structure
 */
export interface TaskMasterTask {
  id: string | number;
  title: string;
  description?: string;
  details?: string;
  testStrategy?: string;
  status: TaskMasterTaskStatus;
  priority?: TaskMasterPriority;
  dependencies?: (string | number)[];
  parentId?: string | number;
  subtasks?: TaskMasterTask[];
  createdAt?: string;
  updatedAt?: string;
  assignedTo?: string;
  tags?: string[];
  metadata?: UnknownRecord;
}

/**
 * Alias for backward compatibility - use TaskMasterTask for new code
 */
export type Task = TaskMasterTask;

/**
 * Kanban column configuration
 */
export interface KanbanColumn {
  id: string;
  title: string;
  status: TaskMasterTaskStatus;
  color: string;
  headerColor: string;
  tasks: TaskMasterTask[];
}

/**
 * Sort field options
 */
export type SortField = 'id' | 'title' | 'status' | 'priority' | 'updated';

/**
 * Sort order
 */
export type SortOrder = 'asc' | 'desc';

/**
 * View mode for tasks display
 */
export type ViewMode = 'kanban' | 'list' | 'table' | 'calendar' | 'grid';

/**
 * Setup wizard data
 */
export interface SetupData {
  projectRoot: string;
  initGit: boolean;
  storeTasksInGit: boolean;
  addAliases: boolean;
  skipInstall: boolean;
  rules: string[];
  mcpConfigured: boolean;
  prdContent: string;
}

/**
 * Project TaskMaster configuration
 */
export interface ProjectTaskMaster {
  hasTaskmaster: boolean;
  isConfigured: boolean;
  hasMCPServer?: boolean;
  taskmaster?: {
    hasTaskmaster: boolean;
    isConfigured: boolean;
  };
}

/**
 * File item for PRD editor
 */
export interface PRDFile {
  name: string | null;
  path: string | null;
  type?: 'file' | 'directory';
  size?: number;
  lastModified?: string;
  isExisting?: boolean;
  content?: string;
  projectName?: string;
  modified?: string | number | Date;
}

/**
 * Provider type for external integrations
 */
export type Provider = 'claude' | 'cursor' | 'codex';
