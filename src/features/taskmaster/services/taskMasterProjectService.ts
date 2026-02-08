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
 * TaskMaster project metadata
 */
export interface TaskMasterMetadata {
  hasTaskmaster?: boolean;
  status?: string;
  metadata?: {
    taskCount?: number;
    completed?: number;
  };
}

/**
 * Enhanced project with TaskMaster data
 */
export interface EnrichedProject extends Project {
  taskmaster?: TaskMasterMetadata;
  taskMasterConfigured: boolean;
  taskMasterStatus: string;
  taskCount: number;
  completedCount: number;
}

/**
 * Options for fetchProjects method
 */
export interface FetchProjectsOptions {
  user: User | null;
  token: string | null;
}

/**
 * Options for fetchMCPStatus method
 */
export interface FetchMCPStatusOptions {
  user: User | null;
  token: string | null;
}

/**
 * Service for handling TaskMaster project-related operations
 */
export class TaskMasterProjectService {
  /**
   * Fetch projects with TaskMaster metadata
   */
  static async fetchProjects({ user, token }: FetchProjectsOptions): Promise<EnrichedProject[]> {
    // Only make API calls if user is authenticated
    if (!user || !token) {
      return [];
    }

    const response = await api.get('/projects');

    if (!response.ok) {
      throw new Error(`Failed to fetch projects: ${response.status}`);
    }

    const projectsData = await response.json();

    // Check if projectsData is an array
    if (!Array.isArray(projectsData)) {
      console.error('Projects API returned non-array data:', projectsData);
      return [];
    }

    // Filter and enrich projects with TaskMaster data
    const enrichedProjects: EnrichedProject[] = projectsData.map(project => ({
      ...project,
      taskMasterConfigured: project.taskmaster?.hasTaskmaster || false,
      taskMasterStatus: project.taskmaster?.status || 'not-configured',
      taskCount: project.taskmaster?.metadata?.taskCount || 0,
      completedCount: project.taskmaster?.metadata?.completed || 0
    }));

    return enrichedProjects;
  }

  /**
   * Update current project with fresh TaskMaster data from projects list
   */
  static updateCurrentProjectTaskMasterData(
    currentProject: Project | null,
    projects: EnrichedProject[]
  ): EnrichedProject | null {
    if (!currentProject) return null;

    const updatedCurrent = projects.find(p => p.name === currentProject.name);
    return updatedCurrent || null;
  }

  /**
   * Fetch MCP server status
   */
  static async fetchMCPStatus({ user, token }: FetchMCPStatusOptions): Promise<any | null> {
    // Only make API calls if user is authenticated
    if (!user || !token) {
      return null;
    }

    const mcpStatus = await api.get('/mcp-utils/taskmaster-server');
    return mcpStatus;
  }
}