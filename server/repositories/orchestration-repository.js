import BaseRepository from './base-repository.js';
import { orchestrationTasksDb } from '../database/orchestration.js';

/**
 * Orchestration Repository
 *
 * Provides data access abstraction for orchestration task management.
 * Wraps the existing orchestrationTasksDb functionality.
 */
class OrchestrationRepository extends BaseRepository {
  constructor() {
    super('orchestration_tasks');
  }

  /**
   * Find an orchestration task by ID
   * @param {string} taskId - The task ID
   * @returns {Promise<Object|null>} The task or null if not found
   */
  async findById(taskId) {
    try {
      return orchestrationTasksDb.getTask(taskId);
    } catch (error) {
      throw new Error(`Failed to find orchestration task ${taskId}: ${error.message}`);
    }
  }

  /**
   * Find all orchestration tasks with optional filtering
   * @param {Object} options - Query options
   * @param {string} [options.parentId] - Filter by parent task ID (null for top-level)
   * @param {string} [options.status] - Filter by status
   * @param {number} [options.phase] - Filter by execution phase
   * @param {boolean} [options.topLevelOnly] - Only show top-level tasks (no subtasks)
   * @param {number} [options.limit] - Maximum number of results (default: 100)
   * @param {number} [options.offset] - Number of results to skip
   * @returns {Promise<Array>} Array of orchestration tasks
   */
  async findAll(options = {}) {
    try {
      const { limit = 100, offset, ...filterOptions } = options;

      let tasks = orchestrationTasksDb.listTasks(filterOptions);

      // Apply pagination if specified
      if (offset) {
        tasks = tasks.slice(offset);
      }
      if (limit && tasks.length > limit) {
        tasks = tasks.slice(0, limit);
      }

      return tasks;
    } catch (error) {
      throw new Error(`Failed to find orchestration tasks: ${error.message}`);
    }
  }

  /**
   * Create a new orchestration task
   * @param {Object} data - Task data
   * @param {string} data.id - Task ID (should be unique, e.g., UUID)
   * @param {string} data.title - Task title
   * @param {Object} [data.options] - Additional options
   * @param {string} [data.options.parentId] - Parent task ID
   * @param {string} [data.options.description] - Task description
   * @param {string} [data.options.priority] - Task priority (low, normal, high, urgent)
   * @param {number} [data.options.phase] - Execution phase
   * @param {Array} [data.options.dependsOn] - Array of task IDs this task depends on
   * @param {string} [data.options.assignedProjectPath] - Project path where task will execute
   * @returns {Promise<Object>} The created task
   */
  async create(data) {
    try {
      const { id, title, options = {} } = data;

      if (!id || !title) {
        throw new Error('id and title are required');
      }

      const result = orchestrationTasksDb.createTask(id, title, options);
      return result;
    } catch (error) {
      throw new Error(`Failed to create orchestration task: ${error.message}`);
    }
  }

  /**
   * Update task status and related fields
   * @param {string} taskId - The task ID
   * @param {Object} data - Data to update
   * @param {string} data.status - New status (pending, in_progress, completed, failed, cancelled)
   * @param {string} [data.sessionId] - Session ID executing the task (for in_progress)
   * @param {Object} [data.result] - Task result (for completed)
   * @param {string} [data.error] - Error message (for failed)
   * @returns {Promise<boolean>} True if updated
   */
  async update(taskId, data) {
    try {
      const { status, sessionId, result, error } = data;

      if (!status) {
        throw new Error('status is required for task updates');
      }

      const options = {};
      if (sessionId) options.sessionId = sessionId;
      if (result) options.result = result;
      if (error) options.error = error;

      return orchestrationTasksDb.updateTaskStatus(taskId, status, options);
    } catch (error) {
      throw new Error(`Failed to update orchestration task ${taskId}: ${error.message}`);
    }
  }

  /**
   * Delete an orchestration task and its subtasks
   * @param {string} taskId - The task ID
   * @returns {Promise<number>} Number of tasks deleted (including subtasks)
   */
  async delete(taskId) {
    try {
      return orchestrationTasksDb.deleteTask(taskId);
    } catch (error) {
      throw new Error(`Failed to delete orchestration task ${taskId}: ${error.message}`);
    }
  }

  /**
   * Count orchestration tasks with optional filtering
   * @param {Object} options - Query options
   * @param {string} [options.parentId] - Filter by parent task ID
   * @param {string} [options.status] - Filter by status
   * @param {number} [options.phase] - Filter by execution phase
   * @param {boolean} [options.topLevelOnly] - Only count top-level tasks
   * @returns {Promise<number>} Number of tasks
   */
  async count(options = {}) {
    try {
      // Get all tasks with the filter and count them
      const tasks = orchestrationTasksDb.listTasks({ ...options, limit: 1000 });
      return tasks.length;
    } catch (error) {
      throw new Error(`Failed to count orchestration tasks: ${error.message}`);
    }
  }

  /**
   * Find subtasks of a parent task
   * @param {string} parentId - The parent task ID
   * @returns {Promise<Array>} Array of subtasks
   */
  async findSubtasks(parentId) {
    try {
      return orchestrationTasksDb.getSubtasks(parentId);
    } catch (error) {
      throw new Error(`Failed to find subtasks for ${parentId}: ${error.message}`);
    }
  }

  /**
   * Check if all dependencies for a task are completed
   * @param {string} taskId - The task ID
   * @returns {Promise<boolean>} True if all dependencies are met
   */
  async areDependenciesMet(taskId) {
    try {
      return orchestrationTasksDb.areDependenciesMet(taskId);
    } catch (error) {
      throw new Error(`Failed to check dependencies for ${taskId}: ${error.message}`);
    }
  }

  /**
   * Get tasks that are ready to execute (pending with all dependencies met)
   * @param {Object} [options] - Query options
   * @param {number} [options.phase] - Filter by execution phase
   * @returns {Promise<Array>} Array of ready tasks
   */
  async findReady(options = {}) {
    try {
      const { phase } = options;
      return orchestrationTasksDb.getReadyTasks(phase);
    } catch (error) {
      throw new Error(`Failed to find ready tasks: ${error.message}`);
    }
  }

  /**
   * Find tasks by status
   * @param {string} status - Task status to filter by
   * @param {Object} [options] - Additional filter options
   * @returns {Promise<Array>} Array of tasks with the specified status
   */
  async findByStatus(status, options = {}) {
    try {
      return this.findAll({ ...options, status });
    } catch (error) {
      throw new Error(`Failed to find tasks by status ${status}: ${error.message}`);
    }
  }

  /**
   * Find tasks by phase
   * @param {number} phase - Execution phase to filter by
   * @param {Object} [options] - Additional filter options
   * @returns {Promise<Array>} Array of tasks in the specified phase
   */
  async findByPhase(phase, options = {}) {
    try {
      return this.findAll({ ...options, phase });
    } catch (error) {
      throw new Error(`Failed to find tasks by phase ${phase}: ${error.message}`);
    }
  }

  /**
   * Find top-level tasks only (no subtasks)
   * @param {Object} [options] - Additional filter options
   * @returns {Promise<Array>} Array of top-level tasks
   */
  async findTopLevel(options = {}) {
    try {
      return this.findAll({ ...options, topLevelOnly: true });
    } catch (error) {
      throw new Error(`Failed to find top-level tasks: ${error.message}`);
    }
  }

  /**
   * Get orchestration statistics
   * @returns {Promise<Object>} Statistics object with status and phase breakdown
   */
  async getStats() {
    try {
      return orchestrationTasksDb.getStats();
    } catch (error) {
      throw new Error(`Failed to get orchestration stats: ${error.message}`);
    }
  }
}

export default new OrchestrationRepository();