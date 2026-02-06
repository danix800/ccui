/**
 * ProjectFilter utility for handling AI Master project filtering
 * Filters out AI Master projects from other worktrees, keeping only the current server's AI Master
 */

const AI_MASTER_PATH_MARKER = '.claude-code-ui/ai-master';

/**
 * Creates a project filter instance with the current AI Master path context
 * @param {string} currentAIMasterPath - The current server's AI Master workspace path
 * @returns {object} Project filter methods
 */
export const createProjectFilter = (currentAIMasterPath) => {
  /**
   * Filter out AI Master projects from other worktrees
   * Only keep the current server's AI Master project
   * @param {Array} projectsList - List of projects to filter
   * @returns {Array} Filtered projects list
   */
  const filterAIMasterProjects = (projectsList) => {
    return projectsList.filter(p => {
      const projectPath = p.path || p.fullPath || '';
      if (projectPath.includes(AI_MASTER_PATH_MARKER)) {
        // This is an AI Master project - only keep current server's AI Master
        return currentAIMasterPath && projectPath === currentAIMasterPath;
      }
      return true;
    });
  };

  /**
   * Check if a project is an AI Master project
   * @param {object} project - Project to check
   * @returns {boolean} True if project is AI Master
   */
  const isAIMasterProject = (project) => {
    const projectPath = project.path || project.fullPath || '';
    return projectPath.includes(AI_MASTER_PATH_MARKER);
  };

  /**
   * Check if the current AI Master exists in the projects list
   * @param {Array} projectsList - List of projects to check
   * @returns {boolean} True if current AI Master exists
   */
  const hasCurrentAIMaster = (projectsList) => {
    if (!currentAIMasterPath) return false;

    return projectsList.some(p => {
      const projectPath = p.path || p.fullPath || '';
      return projectPath.includes(AI_MASTER_PATH_MARKER) &&
             projectPath === currentAIMasterPath;
    });
  };

  /**
   * Create a virtual AI Master project entry
   * @returns {object} Virtual AI Master project
   */
  const createVirtualAIMaster = () => {
    if (!currentAIMasterPath) return null;

    return {
      name: currentAIMasterPath.replace(/\//g, '-').replace(/^-/, ''),
      displayName: 'AI Master',
      fullPath: currentAIMasterPath,
      path: currentAIMasterPath,
      sessions: [],
      sessionMeta: { hasMore: false },
      isVirtual: true  // Mark as virtual until first real session
    };
  };

  return {
    filterAIMasterProjects,
    isAIMasterProject,
    hasCurrentAIMaster,
    createVirtualAIMaster
  };
};

/**
 * Simple project filter function that can be used as a callback
 * @param {Array} projectsList - List of projects to filter
 * @param {string} currentAIMasterPath - Current AI Master path
 * @returns {Array} Filtered projects list
 */
export const filterAIMasterProjects = (projectsList, currentAIMasterPath) => {
  const filter = createProjectFilter(currentAIMasterPath);
  return filter.filterAIMasterProjects(projectsList);
};

export { AI_MASTER_PATH_MARKER };