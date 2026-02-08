/**
 * ProjectFilter utility for handling AI Master project filtering
 * Filters out AI Master projects from other worktrees, keeping only the current server's AI Master
 */

const AI_MASTER_PATH_MARKER = '.claude-code-ui/ai-master';

/**
 * Project interface
 */
export interface Project {
  name: string;
  displayName?: string;
  fullPath?: string;
  path?: string;
  sessions?: any[];
  sessionMeta?: { hasMore: boolean };
  isVirtual?: boolean;
  [key: string]: any;
}

/**
 * Project filter methods
 */
export interface ProjectFilterMethods {
  filterAIMasterProjects: (projectsList: Project[]) => Project[];
  isAIMasterProject: (project: Project) => boolean;
  hasCurrentAIMaster: (projectsList: Project[]) => boolean;
  createVirtualAIMaster: () => Project | null;
}

/**
 * Creates a project filter instance with the current AI Master path context
 * @param currentAIMasterPath - The current server's AI Master workspace path
 * @returns Project filter methods
 */
export const createProjectFilter = (currentAIMasterPath: string | null): ProjectFilterMethods => {
  /**
   * Filter out AI Master projects from other worktrees
   * Only keep the current server's AI Master project
   * @param projectsList - List of projects to filter
   * @returns Filtered projects list
   */
  const filterAIMasterProjects = (projectsList: Project[]): Project[] => {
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
   * @param project - Project to check
   * @returns True if project is AI Master
   */
  const isAIMasterProject = (project: Project): boolean => {
    const projectPath = project.path || project.fullPath || '';
    return projectPath.includes(AI_MASTER_PATH_MARKER);
  };

  /**
   * Check if the current AI Master exists in the projects list
   * @param projectsList - List of projects to check
   * @returns True if current AI Master exists
   */
  const hasCurrentAIMaster = (projectsList: Project[]): boolean => {
    if (!currentAIMasterPath) return false;

    return projectsList.some(p => {
      const projectPath = p.path || p.fullPath || '';
      return projectPath.includes(AI_MASTER_PATH_MARKER) &&
             projectPath === currentAIMasterPath;
    });
  };

  /**
   * Create a virtual AI Master project entry
   * @returns Virtual AI Master project
   */
  const createVirtualAIMaster = (): Project | null => {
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
 * @param projectsList - List of projects to filter
 * @param currentAIMasterPath - Current AI Master path
 * @returns Filtered projects list
 */
export const filterAIMasterProjects = (
  projectsList: Project[],
  currentAIMasterPath: string | null
): Project[] => {
  const filter = createProjectFilter(currentAIMasterPath);
  return filter.filterAIMasterProjects(projectsList);
};

export { AI_MASTER_PATH_MARKER };