import { orchestrationTasksDb } from '../database/orchestration.js';

import { BaseRepository } from './base.js';

import type { QueryOptions } from './base.js';

// Orchestration task-related types
export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled';
export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';

export interface OrchestrationTask {
  id: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  phase: number;
  parent_id?: string;
  depends_on?: string[];
  assigned_project_path?: string;
  session_id?: string;
  result?: unknown;
  error?: string;
  created_at?: string;
  updated_at?: string;
}

export interface OrchestrationQueryOptions extends QueryOptions {
  parentId?: string | null;
  status?: TaskStatus;
  phase?: number;
  topLevelOnly?: boolean;
}

export interface OrchestrationCreateData {
  id: string;
  title: string;
  options?: {
    parentId?: string;
    description?: string;
    priority?: TaskPriority;
    phase?: number;
    dependsOn?: string[];
    assignedProjectPath?: string;
  };
}

export interface TaskUpdateData {
  status: TaskStatus;
  sessionId?: string;
  result?: unknown;
  error?: string;
}

export interface OrchestrationStats {
  total: number;
  byStatus: Record<TaskStatus, number>;
  byPhase: Record<number, number>;
  topLevelTasks: number;
  subtasks: number;
}

/**
 * Orchestration Repository
 *
 * Provides data access abstraction for orchestration task management.
 * Wraps the existing orchestrationTasksDb functionality.
 */
class OrchestrationRepository extends BaseRepository<OrchestrationTask, string> {
  constructor() {
    super('orchestration_tasks');
  }

  /**
   * Find an orchestration task by ID
   * @param taskId - The task ID
   * @returns The task or null if not found
   */
  async findById(taskId: string): Promise<OrchestrationTask | null> {
    try {
      const result = orchestrationTasksDb.getTask(taskId);
      return (result as OrchestrationTask | undefined) ?? null;
    } catch (error) {
      throw new Error(`Failed to find orchestration task ${taskId}: ${(error as Error).message}`);
    }
  }

  /**
   * Find all orchestration tasks with optional filtering
   * @param options - Query options
   * @returns Array of orchestration tasks
   */
  async findAll(options: OrchestrationQueryOptions = {}): Promise<OrchestrationTask[]> {
    try {
      const { limit = 100, offset, ...filterOptions } = options;

      let tasks = orchestrationTasksDb.listTasks(filterOptions) as OrchestrationTask[];

      // Apply pagination if specified
      if (offset) {
        tasks = tasks.slice(offset);
      }
      if (limit && tasks.length > limit) {
        tasks = tasks.slice(0, limit);
      }

      return tasks;
    } catch (error) {
      throw new Error(`Failed to find orchestration tasks: ${(error as Error).message}`);
    }
  }

  /**
   * Create a new orchestration task
   * @param data - Task data
   * @returns The created task
   */
  async create(data: OrchestrationCreateData): Promise<OrchestrationTask> {
    try {
      const { id, title, options = {} } = data;

      if (!id || !title) {
        throw new Error('id and title are required');
      }

      const result = orchestrationTasksDb.createTask(id, title, options);
      return result as OrchestrationTask;
    } catch (error) {
      throw new Error(`Failed to create orchestration task: ${(error as Error).message}`);
    }
  }

  /**
   * Update task status and related fields
   * @param taskId - The task ID
   * @param data - Data to update
   * @returns True if updated
   */
  async update(taskId: string, data: TaskUpdateData): Promise<boolean> {
    try {
      const { status, sessionId, result, error } = data;

      if (!status) {
        throw new Error('status is required for task updates');
      }

      const options: Record<string, unknown> = {};
      if (sessionId) options.sessionId = sessionId;
      if (result) options.result = result;
      if (error) options.error = error;

      return orchestrationTasksDb.updateTaskStatus(taskId, status, options);
    } catch (error) {
      throw new Error(`Failed to update orchestration task ${taskId}: ${(error as Error).message}`);
    }
  }

  /**
   * Delete an orchestration task and its subtasks
   * @param taskId - The task ID
   * @returns Number of tasks deleted (including subtasks)
   */
  async delete(taskId: string): Promise<boolean> {
    try {
      const deletedCount = orchestrationTasksDb.deleteTask(taskId);
      return deletedCount > 0;
    } catch (error) {
      throw new Error(`Failed to delete orchestration task ${taskId}: ${(error as Error).message}`);
    }
  }

  /**
   * Count orchestration tasks with optional filtering
   * @param options - Query options
   * @returns Number of tasks
   */
  async count(options: OrchestrationQueryOptions = {}): Promise<number> {
    try {
      // Get all tasks with the filter and count them
      const tasks = orchestrationTasksDb.listTasks({ ...options, limit: 1000 });
      return tasks.length;
    } catch (error) {
      throw new Error(`Failed to count orchestration tasks: ${(error as Error).message}`);
    }
  }

  /**
   * Find subtasks of a parent task
   * @param parentId - The parent task ID
   * @returns Array of subtasks
   */
  async findSubtasks(parentId: string): Promise<OrchestrationTask[]> {
    try {
      return orchestrationTasksDb.getSubtasks(parentId) as OrchestrationTask[];
    } catch (error) {
      throw new Error(`Failed to find subtasks for ${parentId}: ${(error as Error).message}`);
    }
  }

  /**
   * Check if all dependencies for a task are completed
   * @param taskId - The task ID
   * @returns True if all dependencies are met
   */
  async areDependenciesMet(taskId: string): Promise<boolean> {
    try {
      return orchestrationTasksDb.areDependenciesMet(taskId);
    } catch (error) {
      throw new Error(`Failed to check dependencies for ${taskId}: ${(error as Error).message}`);
    }
  }

  /**
   * Get tasks that are ready to execute (pending with all dependencies met)
   * @param options - Query options
   * @returns Array of ready tasks
   */
  async findReady(options: { phase?: number } = {}): Promise<OrchestrationTask[]> {
    try {
      const { phase } = options;
      return orchestrationTasksDb.getReadyTasks(phase) as OrchestrationTask[];
    } catch (error) {
      throw new Error(`Failed to find ready tasks: ${(error as Error).message}`);
    }
  }

  /**
   * Find tasks by status
   * @param status - Task status to filter by
   * @param options - Additional filter options
   * @returns Array of tasks with the specified status
   */
  async findByStatus(
    status: TaskStatus,
    options: Omit<OrchestrationQueryOptions, 'status'> = {}
  ): Promise<OrchestrationTask[]> {
    try {
      return this.findAll({ ...options, status });
    } catch (error) {
      throw new Error(`Failed to find tasks by status ${status}: ${(error as Error).message}`);
    }
  }

  /**
   * Find tasks by phase
   * @param phase - Execution phase to filter by
   * @param options - Additional filter options
   * @returns Array of tasks in the specified phase
   */
  async findByPhase(
    phase: number,
    options: Omit<OrchestrationQueryOptions, 'phase'> = {}
  ): Promise<OrchestrationTask[]> {
    try {
      return this.findAll({ ...options, phase });
    } catch (error) {
      throw new Error(`Failed to find tasks by phase ${phase}: ${(error as Error).message}`);
    }
  }

  /**
   * Find top-level tasks only (no subtasks)
   * @param options - Additional filter options
   * @returns Array of top-level tasks
   */
  async findTopLevel(
    options: Omit<OrchestrationQueryOptions, 'topLevelOnly'> = {}
  ): Promise<OrchestrationTask[]> {
    try {
      return this.findAll({ ...options, topLevelOnly: true });
    } catch (error) {
      throw new Error(`Failed to find top-level tasks: ${(error as Error).message}`);
    }
  }

  /**
   * Get orchestration statistics
   * @returns Statistics object with status and phase breakdown
   */
  async getStats(): Promise<OrchestrationStats> {
    try {
      return orchestrationTasksDb.getStats() as unknown as OrchestrationStats;
    } catch (error) {
      throw new Error(`Failed to get orchestration stats: ${(error as Error).message}`);
    }
  }
}

export default new OrchestrationRepository();
