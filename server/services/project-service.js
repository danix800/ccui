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
  isProjectEmpty
} from '../projects/index.js';
import { getProvider } from '../providers/index.js';
import sessionService from './session-service.js';

/**
 * Project Service class
 * Provides unified project management operations
 */
class ProjectService {
  constructor() {
    // Cache for project data with TTL
    this.projectCache = new Map();
    this.cacheTimeout = 30000; // 30 seconds cache TTL
  }

  /**
   * Lists all discovered projects
   *
   * @param {Object} options - Query options
   * @param {boolean} [options.refresh=false] - Force refresh from disk
   * @param {boolean} [options.includeSessionCounts=false] - Include session counts
   * @returns {Promise<Array>} Array of project data
   */
  async listProjects(options = {}) {
    const { refresh = false, includeSessionCounts = false } = options;

    // Check cache unless refresh is requested
    const cacheKey = 'all_projects';
    if (!refresh && this.projectCache.has(cacheKey)) {
      const cached = this.projectCache.get(cacheKey);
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
          project.sessionCount = sessionsResult.total || 0;
        } catch (err) {
          project.sessionCount = 0;
        }
      }
    }

    // Update cache
    this.projectCache.set(cacheKey, {
      data: projects,
      timestamp: Date.now()
    });

    return projects;
  }

  /**
   * Gets a single project by name
   *
   * @param {string} projectName - Encoded project name
   * @returns {Promise<Object|null>} Project data or null if not found
   */
  async getProject(projectName) {
    const projects = await this.listProjects();
    return projects.find(p => p.name === projectName) || null;
  }

  /**
   * Adds a project manually by path
   *
   * @param {string} projectPath - Full path to the project directory
   * @param {string} [displayName] - Optional display name
   * @returns {Promise<Object>} Added project data
   * @throws {Error} If project addition fails
   */
  async addProject(projectPath, displayName) {
    const project = await addProject(projectPath.trim(), displayName);

    // Invalidate cache
    this.clearCache();

    return {
      success: true,
      projectName: project.name,
      displayName: project.displayName,
      path: project.fullPath || projectPath
    };
  }

  /**
   * Renames a project
   *
   * @param {string} projectName - Current project name
   * @param {string} newDisplayName - New display name
   * @returns {Promise<Object>} Updated project data
   */
  async renameProject(projectName, newDisplayName) {
    const result = await renameProjectData(projectName, newDisplayName);

    // Invalidate cache
    this.clearCache();

    return result;
  }

  /**
   * Deletes a project
   *
   * @param {string} projectName - Project name to delete
   * @param {Object} options - Deletion options
   * @param {boolean} [options.force=false] - Force deletion even if project has sessions
   * @returns {Promise<boolean>} True if deleted successfully
   * @throws {Error} If deletion fails
   */
  async deleteProject(projectName, options = {}) {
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
   * @param {string} projectName - Project name
   * @param {Object} options - Query options
   * @param {number} [options.limit=20] - Maximum sessions to return
   * @param {number} [options.offset=0] - Number of sessions to skip
   * @returns {Promise<Object>} Sessions with pagination info
   */
  async getProjectSessions(projectName, options = {}) {
    return await sessionService.listSessions(projectName, options);
  }

  /**
   * Gets project statistics
   *
   * @param {string} projectName - Project name
   * @returns {Promise<Object>} Project statistics
   */
  async getProjectStats(projectName) {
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
      providers: this.getAvailableProvidersForProject(project)
    };
  }

  /**
   * Gets available providers for a project
   *
   * @param {Object} project - Project data
   * @returns {Array<string>} Array of available provider names
   */
  getAvailableProvidersForProject(project) {
    const providers = [];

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
   * @param {string} projectName - Project name
   * @returns {Promise<boolean>} True if project exists
   */
  async projectExists(projectName) {
    const project = await this.getProject(projectName);
    return project !== null;
  }

  /**
   * Clears the project cache
   */
  clearCache() {
    this.projectCache.clear();
  }

  /**
   * Refreshes project data
   *
   * @returns {Promise<Array>} Updated project list
   */
  async refresh() {
    this.clearCache();
    return await this.listProjects({ refresh: true });
  }
}

// Export singleton instance
const projectService = new ProjectService();
export default projectService;

// Named exports for flexibility
export { ProjectService };
