import { api } from '../../../utils/api';
import type { Project } from '@/types';

/**
 * User authentication object
 */
export interface User {
  id: string;
  username: string;
  [key: string]: any;
}

/**
 * TaskMaster task object
 */
export interface TaskMasterTask {
  id?: string;
  status: 'pending' | 'in-progress' | 'completed' | 'failed';
  [key: string]: any;
}

/**
 * Options for fetchTasks method
 */
export interface FetchTasksOptions {
  project: Project | null;
  user: User | null;
  token: string | null;
}

/**
 * Result object returned by fetchTasks and clearTasks
 */
export interface TasksResult {
  tasks: TaskMasterTask[];
  nextTask: TaskMasterTask | null;
}

/**
 * Service for handling TaskMaster task-related operations
 */
export class TaskMasterTaskService {
  /**
   * Fetch tasks for a specific project
   */
  static async fetchTasks({ project, user, token }: FetchTasksOptions): Promise<TasksResult> {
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

    const tasks: TaskMasterTask[] = data.tasks || [];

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
   */
  static clearTasks(): TasksResult {
    return {
      tasks: [],
      nextTask: null
    };
  }
}