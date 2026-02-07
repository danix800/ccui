import { api } from '../../../utils/api';

/**
 * Service for handling TaskMaster task-related operations
 */
export class TaskMasterTaskService {
  /**
   * Fetch tasks for a specific project
   * @param {Object} options - Options object
   * @param {Object} options.project - Project object (must have name property)
   * @param {Object} options.user - User object for authentication check
   * @param {string} options.token - Authentication token
   * @returns {Promise<Object>} Object with tasks array and nextTask
   */
  static async fetchTasks({ project, user, token }) {
    if (!project) {
      return { tasks: [], nextTask: null };
    }

    // Only make API calls if user is authenticated
    if (!user || !token) {
      return { tasks: [], nextTask: null };
    }

    // Load tasks from the TaskMaster API endpoint
    const response = await api.get(`/taskmaster/tasks/${encodeURIComponent(project.name)}`);

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.message || 'Failed to load tasks');
    }

    const data = await response.json();

    const tasks = data.tasks || [];

    // Find next task (pending or in-progress)
    const nextTask = tasks.find(task =>
      task.status === 'pending' || task.status === 'in-progress'
    ) || null;

    return {
      tasks,
      nextTask
    };
  }

  /**
   * Clear tasks state - returns empty state
   * @returns {Object} Empty tasks state
   */
  static clearTasks() {
    return {
      tasks: [],
      nextTask: null
    };
  }
}