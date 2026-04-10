import { api } from '@/utils/api';
import { pathToProjectName } from '@shared/utils/project-name';

import type { TaskMasterTask as Task } from '@/features/taskmaster/types';
import type { ProjectViewModel, User } from '@shared/models';

/**
 * Re-export TaskMasterTask from types for backward compatibility
 */
export type { TaskMasterTask } from '@/features/taskmaster/types';

/**
 * Options for fetchTasks method
 */
export interface FetchTasksOptions {
  project: ProjectViewModel | null;
  user: User | null;
  token: string | null;
}

/**
 * Result object returned by fetchTasks and clearTasks
 */
export interface TasksResult {
  tasks: Task[];
  nextTask: Task | null;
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
    const response = await api.get(
      `/taskmaster/tasks/${encodeURIComponent(pathToProjectName(project.path))}`
    );

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.message || 'Failed to load tasks');
    }

    const data = await response.json();

    const tasks: Task[] = data.tasks || [];

    // Find next task (pending or in-progress)
    const nextTask =
      tasks.find((task) => task.status === 'pending' || task.status === 'in-progress') || null;

    return {
      tasks,
      nextTask,
    };
  }

  /**
   * Clear tasks state - returns empty state
   */
  static clearTasks(): TasksResult {
    return {
      tasks: [],
      nextTask: null,
    };
  }
}
