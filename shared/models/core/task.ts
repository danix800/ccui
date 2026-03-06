import { z } from 'zod';

import { PrioritySchema } from '@shared/models/core/message';

// ============================================================================
// ENUMS
// ============================================================================

export const TaskStatusSchema = z.enum([
  'pending',
  'in_progress',
  'completed',
  'failed',
  'cancelled',
]);

export type TaskStatus = z.infer<typeof TaskStatusSchema>;

// Extended status schema for TaskMaster compatibility
export const TaskMasterTaskStatusSchema = z.enum([
  'pending',
  'in_progress',
  'completed',
  'failed',
  'cancelled',
  'blocked',
  'deferred',
  'review',
  'todo',
  'done',
]);

export type TaskMasterTaskStatus = z.infer<typeof TaskMasterTaskStatusSchema>;

// Task metadata schema for extensible properties
export const TaskMetadataSchema = z.record(z.string(), z.unknown());
export type TaskMetadata = z.infer<typeof TaskMetadataSchema>;

// ============================================================================
// ORCHESTRATION TASK
// ============================================================================

export const OrchestrationTaskSchema = z.object({
  id: z.string(),
  parent_id: z.string().nullable().optional(),
  title: z.string(),
  description: z.string().nullable().optional(),
  status: z.union([TaskStatusSchema, z.string()]),
  priority: z.union([PrioritySchema, z.string()]),
  assigned_session_id: z.string().nullable().optional(),
  assigned_project_path: z.string().nullable().optional(),
  phase: z.number(),
  depends_on: z.array(z.string()).nullable().optional(),
  result: z.record(z.string(), z.unknown()).nullable().optional(),
  error: z.string().nullable().optional(),
  created_at: z.string(),
  started_at: z.string().nullable().optional(),
  completed_at: z.string().nullable().optional(),
});

export type OrchestrationTask = z.infer<typeof OrchestrationTaskSchema>;

// ============================================================================
// TASK REQUEST
// ============================================================================

export const TaskRequestSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().optional(),
  parentId: z.string().optional(),
  priority: z.union([PrioritySchema, z.string()]).optional(),
  phase: z.number().optional(),
  dependsOn: z.array(z.string()).optional(),
  assignedProjectPath: z.string().optional(),
});

export type TaskRequest = z.infer<typeof TaskRequestSchema>;

// ============================================================================
// TASK LIST RESPONSE
// ============================================================================

export const TaskListResponseSchema = z.object({
  tasks: z.array(OrchestrationTaskSchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});

export type TaskListResponse = z.infer<typeof TaskListResponseSchema>;

// ============================================================================
// ORCHESTRATION STATISTICS
// ============================================================================

export const OrchestrationStatisticsSchema = z.object({
  byStatus: z
    .array(
      z.object({
        status: z.string(),
        count: z.number(),
      })
    )
    .optional(),
  byPhase: z
    .array(
      z.object({
        phase: z.number(),
        count: z.number(),
      })
    )
    .optional(),
  pendingByPriority: z
    .array(
      z.object({
        priority: z.string(),
        count: z.number(),
      })
    )
    .optional(),
});

export type OrchestrationStatistics = z.infer<typeof OrchestrationStatisticsSchema>;

// ============================================================================
// TASKMASTER VIEW MODEL
// ============================================================================

// Extended priority schema for TaskMaster compatibility
export const TaskMasterPrioritySchema = z.enum(['low', 'normal', 'medium', 'high', 'urgent']);
export type TaskMasterPriority = z.infer<typeof TaskMasterPrioritySchema>;

export const TaskMasterTaskSchema = z.object({
  id: z.union([z.string(), z.number()]),
  title: z.string(),
  description: z.string().optional(),
  details: z.string().optional(),
  status: TaskMasterTaskStatusSchema,
  priority: TaskMasterPrioritySchema.optional(),
  dependencies: z.array(z.union([z.string(), z.number()])).optional(),
  parentId: z.union([z.string(), z.number()]).optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  assignedTo: z.string().optional(),
  tags: z.array(z.string()).optional(),
  metadata: TaskMetadataSchema.optional(),
});

export type TaskMasterTask = z.infer<typeof TaskMasterTaskSchema>;

// ============================================================================
// UI VIEW MODEL
// ============================================================================

export const TaskViewModelSchema = z.object({
  id: z.union([z.string(), z.number()]),
  title: z.string(),
  description: z.string().optional(),
  status: TaskMasterTaskStatusSchema,
  priority: TaskMasterPrioritySchema.optional(),
  parentId: z.union([z.string(), z.number()]).optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  metadata: TaskMetadataSchema.optional(),
});

export type TaskViewModel = z.infer<typeof TaskViewModelSchema>;

// ============================================================================
// DATABASE ROW TYPE (snake_case)
// ============================================================================

export const TaskDatabaseRowSchema = z.object({
  id: z.string(),
  parent_id: z.string().nullable().optional(),
  title: z.string(),
  description: z.string().nullable().optional(),
  status: z.string(),
  priority: z.string(),
  assigned_session_id: z.string().nullable().optional(),
  assigned_project_path: z.string().nullable().optional(),
  phase: z.number(),
  depends_on: z.string().nullable().optional(), // JSON string
  result: z.string().nullable().optional(), // JSON string
  error: z.string().nullable().optional(),
  created_at: z.string(),
  started_at: z.string().nullable().optional(),
  completed_at: z.string().nullable().optional(),
});

export type TaskDatabaseRow = z.infer<typeof TaskDatabaseRowSchema>;

// ============================================================================
// TRANSFORMATION FUNCTIONS
// ============================================================================

/**
 * Status mapping between OrchestrationTask and TaskMaster
 */
export const TASK_STATUS_MAPPING = {
  // OrchestrationTask -> TaskMasterTask
  toTaskMaster: {
    pending: 'todo',
    in_progress: 'in_progress',
    completed: 'done',
    failed: 'cancelled',
    cancelled: 'cancelled',
  } as const,
  // TaskMasterTask -> OrchestrationTask
  toOrchestration: {
    todo: 'pending',
    pending: 'pending',
    in_progress: 'in_progress',
    done: 'completed',
    completed: 'completed',
    failed: 'failed',
    cancelled: 'cancelled',
    blocked: 'pending', // blocked tasks are pending execution
    deferred: 'cancelled', // deferred is effectively cancelled for orchestration
    review: 'in_progress', // review is still in progress
  } as const,
} as const;

/**
 * Priority mapping between normal/medium
 */
export const TASK_PRIORITY_MAPPING = {
  toNormal: {
    medium: 'normal',
  } as const,
  toMedium: {
    normal: 'medium',
  } as const,
} as const;

/**
 * Convert database row to OrchestrationTask
 */
export function toOrchestrationTaskFromDB(row: TaskDatabaseRow): OrchestrationTask {
  return {
    id: row.id,
    parent_id: row.parent_id,
    title: row.title,
    description: row.description,
    status: row.status as TaskStatus, // validated by schema
    priority: row.priority as z.infer<typeof PrioritySchema>,
    assigned_session_id: row.assigned_session_id,
    assigned_project_path: row.assigned_project_path,
    phase: row.phase,
    depends_on: row.depends_on ? JSON.parse(row.depends_on) : null,
    result: row.result ? JSON.parse(row.result) : null,
    error: row.error,
    created_at: row.created_at,
    started_at: row.started_at,
    completed_at: row.completed_at,
  };
}

/**
 * Convert OrchestrationTask to database row
 */
export function toTaskDatabaseRowFromOrchestration(
  task: OrchestrationTask
): Omit<TaskDatabaseRow, 'created_at'> {
  return {
    id: task.id,
    parent_id: task.parent_id,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    assigned_session_id: task.assigned_session_id,
    assigned_project_path: task.assigned_project_path,
    phase: task.phase,
    depends_on: task.depends_on ? JSON.stringify(task.depends_on) : null,
    result: task.result ? JSON.stringify(task.result) : null,
    error: task.error,
    started_at: task.started_at,
    completed_at: task.completed_at,
  };
}

/**
 * Convert OrchestrationTask to TaskMasterTask
 */
export function toTaskMasterFromOrchestration(task: OrchestrationTask): TaskMasterTask {
  const mappedStatus =
    TASK_STATUS_MAPPING.toTaskMaster[
      task.status as keyof typeof TASK_STATUS_MAPPING.toTaskMaster
    ] || task.status;

  // Handle priority mapping - convert 'normal' to 'medium' for TaskMaster compatibility
  let mappedPriority: TaskMasterPriority | undefined = task.priority as TaskMasterPriority;
  if (task.priority === 'normal') {
    mappedPriority = 'medium';
  }

  return {
    id: task.id,
    title: task.title,
    description: task.description || undefined,
    status: mappedStatus as TaskMasterTaskStatus,
    priority: mappedPriority,
    dependencies: task.depends_on || undefined,
    parentId: task.parent_id || undefined,
    createdAt: task.created_at,
    updatedAt: task.completed_at || task.started_at || undefined,
    assignedTo: task.assigned_session_id || undefined,
    metadata: task.result ? { result: task.result } : undefined,
  };
}

/**
 * Convert TaskMasterTask to OrchestrationTask
 */
export function toOrchestrationFromTaskMaster(task: TaskMasterTask): Partial<OrchestrationTask> {
  const mappedStatus =
    TASK_STATUS_MAPPING.toOrchestration[
      task.status as keyof typeof TASK_STATUS_MAPPING.toOrchestration
    ] || 'pending';

  // Handle priority mapping - convert 'medium' to 'normal' for OrchestrationTask compatibility
  let mappedPriority: z.infer<typeof PrioritySchema> = task.priority as z.infer<
    typeof PrioritySchema
  >;
  if (task.priority === 'medium') {
    mappedPriority = 'normal';
  }

  return {
    id: String(task.id),
    title: task.title,
    description: task.description || null,
    status: mappedStatus as TaskStatus,
    priority: mappedPriority || 'normal',
    assigned_session_id: task.assignedTo || null,
    phase: 1, // Default phase
    depends_on: task.dependencies?.map(String) || null,
    result: task.metadata || null,
    parent_id: task.parentId ? String(task.parentId) : null,
    created_at: task.createdAt || new Date().toISOString(),
  };
}

/**
 * Convert OrchestrationTask to TaskViewModel (UI display)
 */
export function toViewModelFromOrchestration(task: OrchestrationTask): TaskViewModel {
  const taskMaster = toTaskMasterFromOrchestration(task);

  return {
    id: taskMaster.id,
    title: taskMaster.title,
    description: taskMaster.description,
    status: taskMaster.status,
    priority: taskMaster.priority,
    parentId: taskMaster.parentId,
    createdAt: taskMaster.createdAt,
    updatedAt: taskMaster.updatedAt,
    metadata: taskMaster.metadata,
  };
}

/**
 * Convert TaskMasterTask to TaskViewModel
 */
export function toViewModelFromTaskMaster(task: TaskMasterTask): TaskViewModel {
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    parentId: task.parentId,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    metadata: task.metadata,
  };
}
