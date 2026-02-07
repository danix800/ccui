import { api } from '../../../utils/api';

/**
 * Service for handling TaskMaster project-related operations
 */
export class TaskMasterProjectService {
  /**
   * Fetch projects with TaskMaster metadata
   * @param {Object} options - Options object
   * @param {Object} options.user - User object for authentication check
   * @param {string} options.token - Authentication token
   * @returns {Promise<Array>} Array of enriched projects or empty array
   */
  static async fetchProjects({ user, token }) {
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
    const enrichedProjects = projectsData.map(project => ({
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
   * @param {Object} currentProject - Current project object
   * @param {Array} projects - List of projects with TaskMaster data
   * @returns {Object|null} Updated project object or null if not found
   */
  static updateCurrentProjectTaskMasterData(currentProject, projects) {
    if (!currentProject) return null;

    const updatedCurrent = projects.find(p => p.name === currentProject.name);
    return updatedCurrent || null;
  }

  /**
   * Fetch MCP server status
   * @param {Object} options - Options object
   * @param {Object} options.user - User object for authentication check
   * @param {string} options.token - Authentication token
   * @returns {Promise<Object|null>} MCP server status or null
   */
  static async fetchMCPStatus({ user, token }) {
    // Only make API calls if user is authenticated
    if (!user || !token) {
      return null;
    }

    const mcpStatus = await api.get('/mcp-utils/taskmaster-server');
    return mcpStatus;
  }
}