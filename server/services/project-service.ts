/**
 * Project Service
 *
 * Business logic layer for project management.
 * Handles project discovery, configuration, and lifecycle operations.
 *
 * @module services/project-service
 */

import {
  getProjects as getProjectsData,
  addProjectManually as addProject,
  renameProject as renameProjectData,
  deleteProject as deleteProjectData,
  isProjectEmpty,
} from '../projects/index.js';
import { getProvider } from '../providers/index.js';
import sessionService from './session-service.js';

interface ProjectData {
  name: string;
  displayName?: string;
  fullPath?: string;
  source?: string;
  sessionCount?: number;
}

interface ListProjectsOptions {
  refresh?: boolean;
  includeSessionCounts?: boolean;
}

interface DeleteProjectOptions {
  force?: boolean;
}

interface SessionOptions {
  limit?: number;
  offset?: number;
}

interface AddProjectResult {
  success: boolean;
  projectName: string;
  displayName?: string;
  path: string;
}

interface ProjectStats {
  projectName: string;
  displayName?: string;
  path?: string;
  totalSessions: number;
  providers: string[];
}

interface CacheEntry {
  data: ProjectData[];
  timestamp: number;
}

/**
 * Project Service class
 * Provides unified project management operations
 */
class ProjectService {
  private projectCache: Map<string, CacheEntry>;
  private cacheTimeout: number;

  constructor() {
    // Cache for project data with TTL
    this.projectCache = new Map();
    this.cacheTimeout = 30000; // 30 seconds cache TTL
  }

  /**
   * Lists all discovered projects
   *
   * @param options - Query options
   * @returns Array of project data
   */
  async listProjects(options: ListProjectsOptions = {}): Promise<ProjectData[]> {
    const { refresh = false, includeSessionCounts = false } = options;

    // Check cache unless refresh is requested
    const cacheKey = 'all_projects';
    if (!refresh && this.projectCache.has(cacheKey)) {
      const cached = this.projectCache.get(cacheKey)!;
      if (Date.now() - cached.timestamp < this.cacheTimeout) {
        return cached.data;
      }
    }

    // Fetch projects from disk
    const projects = await getProjectsData();

    // Optionally include session counts
    if (includeSessionCounts) {
      for (const project of projects) {
        try {
          const sessionsResult = await sessionService.listSessions(project.name, { limit: 1 });
          (project as ProjectData).sessionCount = sessionsResult.total || 0;
        } catch (err) {
          (project as ProjectData).sessionCount = 0;
        }
      }
    }

    // Update cache
    this.projectCache.set(cacheKey, {
      data: projects,
      timestamp: Date.now(),
    });

    return projects;
  }

  /**
   * Gets a single project by name
   *
   * @param projectName - Encoded project name
   * @returns Project data or null if not found
   */
  async getProject(projectName: string): Promise<ProjectData | null> {
    const projects = await this.listProjects();
    return projects.find((p) => p.name === projectName) || null;
  }

  /**
   * Adds a project manually by path
   *
   * @param projectPath - Full path to the project directory
   * @param displayName - Optional display name
   * @returns Added project data
   * @throws Error If project addition fails
   */
  async addProject(projectPath: string, displayName?: string): Promise<AddProjectResult> {
    const project = await addProject(projectPath.trim(), displayName);

    // Invalidate cache
    this.clearCache();

    return {
      success: true,
      projectName: project.name,
      displayName: project.displayName,
      path: project.fullPath || projectPath,
    };
  }

  /**
   * Renames a project
   *
   * @param projectName - Current project name
   * @param newDisplayName - New display name
   * @returns Updated project data
   */
  async renameProject(projectName: string, newDisplayName: string): Promise<any> {
    const result = await renameProjectData(projectName, newDisplayName);

    // Invalidate cache
    this.clearCache();

    return result;
  }

  /**
   * Deletes a project
   *
   * @param projectName - Project name to delete
   * @param options - Deletion options
   * @returns True if deleted successfully
   * @throws Error If deletion fails
   */
  async deleteProject(projectName: string, options: DeleteProjectOptions = {}): Promise<boolean> {
    const { force = false } = options;

    // Check if project has sessions
    if (!force) {
      const isEmpty = await isProjectEmpty(projectName);
      if (!isEmpty) {
        throw new Error('Project has sessions. Use force=true to delete anyway.');
      }
    }

    await deleteProjectData(projectName, force);

    // Invalidate cache
    this.clearCache();

    return true;
  }

  /**
   * Gets sessions for a project
   *
   * @param projectName - Project name
   * @param options - Query options
   * @returns Sessions with pagination info
   */
  async getProjectSessions(projectName: string, options: SessionOptions = {}): Promise<any> {
    return await sessionService.listSessions(projectName, options);
  }

  /**
   * Gets project statistics
   *
   * @param projectName - Project name
   * @returns Project statistics
   */
  async getProjectStats(projectName: string): Promise<ProjectStats> {
    const project = await this.getProject(projectName);
    if (!project) {
      throw new Error(`Project '${projectName}' not found`);
    }

    const sessionsResult = await sessionService.listSessions(projectName, { limit: 1000 });

    return {
      projectName: project.name,
      displayName: project.displayName,
      path: project.fullPath,
      totalSessions: sessionsResult.total,
      providers: this.getAvailableProvidersForProject(project),
    };
  }

  /**
   * Gets available providers for a project
   *
   * @param project - Project data
   * @returns Array of available provider names
   */
  getAvailableProvidersForProject(project: ProjectData): string[] {
    const providers: string[] = [];

    // Claude is always available for Claude Code projects
    if (project.source === 'claude' || project.source === 'both') {
      providers.push('claude');
    }

    // Check for Cursor sessions
    if (project.source === 'cursor' || project.source === 'both') {
      providers.push('cursor');
    }

    // Check for Codex sessions
    if (project.source === 'codex' || project.source === 'both') {
      providers.push('codex');
    }

    return providers.length > 0 ? providers : ['claude'];
  }

  /**
   * Checks if a project exists
   *
   * @param projectName - Project name
   * @returns True if project exists
   */
  async projectExists(projectName: string): Promise<boolean> {
    const project = await this.getProject(projectName);
    return project !== null;
  }

  /**
   * Clears the project cache
   */
  clearCache(): void {
    this.projectCache.clear();
  }

  /**
   * Refreshes project data
   *
   * @returns Updated project list
   */
  async refresh(): Promise<ProjectData[]> {
    this.clearCache();
    return await this.listProjects({ refresh: true });
  }
}

// Export singleton instance
const projectService = new ProjectService();
export default projectService;

// Named exports for flexibility
export { ProjectService };
