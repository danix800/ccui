/**
 * ProjectFilter utility — creates a virtual AI Master entry for the sidebar.
 * Backend filters AI Master from the projects list; frontend only needs to add the virtual entry.
 */

import type { ProjectListItem } from '@shared/models';

/**
 * Create a virtual AI Master project entry for the sidebar.
 * @param currentAIMasterPath - The resolved AI Master workspace path from the server
 * @returns Virtual AI Master project, or null if path is not available
 */
export const createVirtualAIMaster = (
  currentAIMasterPath: string | null
): ProjectListItem | null => {
  if (!currentAIMasterPath) return null;

  return {
    id: currentAIMasterPath.replace(/\//g, '-').replace(/^-/, ''),
    name: currentAIMasterPath.replace(/\//g, '-').replace(/^-/, ''),
    displayName: 'AI Master',
    path: currentAIMasterPath,
    type: 'local',
    created_at: new Date().toISOString(),
    sessions: [],
    sessionMeta: { hasMore: false, totalCount: 0 },
    isVirtual: true,
  };
};

/**
 * Check if a project is an AI Master project by comparing against the known path.
 * @param project - Project to check
 * @param currentAIMasterPath - The resolved AI Master workspace path
 * @returns True if project is AI Master
 */
export const isAIMasterProject = (
  project: ProjectListItem,
  currentAIMasterPath: string | null
): boolean => {
  if (!currentAIMasterPath) return false;
  return (project.path || '') === currentAIMasterPath;
};
