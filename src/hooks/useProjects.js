import { useState, useEffect, useCallback, useRef } from 'react';
import { api, authenticatedFetch } from '../utils/api';
import { createProjectFilter, AI_MASTER_PATH_MARKER } from '../utils/projectFilter';
import { isUpdateAdditive, hasActiveSession } from '../utils/projectUpdateStrategy';
import { useLoadingProgress } from './useLoadingProgress';

/**
 * Custom hook for managing projects state and operations
 * Handles project loading, refreshing, filtering, and selection logic
 */
export const useProjects = () => {
  const [projects, setProjects] = useState([]);
  const [selectedProject, setSelectedProject] = useState(null);
  const [isLoadingProjects, setIsLoadingProjects] = useState(true);

  // Use the extracted loading progress hook
  const { loadingProgress, setLoadingProgressWithTimeout } = useLoadingProgress();

  // Ref to store current AI Master workspace path for filtering
  const currentAIMasterPathRef = useRef(null);

  // Ref to access current projects without creating callback dependency
  // This prevents infinite loop when updateProjectsFromWebSocket is used in useEffect
  const projectsRef = useRef(projects);
  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  const fetchProjects = useCallback(async () => {
    try {
      setIsLoadingProjects(true);
      const response = await api.projects();
      let data = await response.json();

      // Get current server's AI Master workspace path
      try {
        const aiMasterResponse = await authenticatedFetch('/api/ai-master/workspace');
        if (aiMasterResponse.ok) {
          const aiMasterInfo = await aiMasterResponse.json();
          currentAIMasterPathRef.current = aiMasterInfo.workspacePath;
        }
      } catch (error) {
        // AI Master workspace not ready yet - this is expected on first load
      }

      const currentAIMasterPath = currentAIMasterPathRef.current;
      const projectFilter = createProjectFilter(currentAIMasterPath);

      // Filter AI Master projects and add virtual entry if needed
      data = projectFilter.filterAIMasterProjects(data);
      if (currentAIMasterPath && !projectFilter.hasCurrentAIMaster(data)) {
        const virtualAIMaster = projectFilter.createVirtualAIMaster();
        if (virtualAIMaster) {
          data.unshift(virtualAIMaster);
        }
      }

      // Always fetch Cursor sessions for each project so we can combine views
      for (let project of data) {
        // Skip cursor session fetch for virtual AI Master
        if (project.isVirtual) continue;

        try {
          const url = `/api/cursor/sessions?projectPath=${encodeURIComponent(project.fullPath || project.path)}`;
          const cursorResponse = await authenticatedFetch(url);
          if (cursorResponse.ok) {
            const cursorData = await cursorResponse.json();
            if (cursorData.success && cursorData.sessions) {
              project.cursorSessions = cursorData.sessions;
            } else {
              project.cursorSessions = [];
            }
          } else {
            project.cursorSessions = [];
          }
        } catch (error) {
          console.error(`Error fetching Cursor sessions for project ${project.name}:`, error);
          project.cursorSessions = [];
        }
      }

      // Optimize to preserve object references when data hasn't changed
      setProjects(prevProjects => {
        // If no previous projects, just set the new data
        if (prevProjects.length === 0) {
          return data;
        }

        // Check if the projects data has actually changed
        const hasChanges = data.some((newProject, index) => {
          const prevProject = prevProjects[index];
          if (!prevProject) return true;

          // Compare key properties that would affect UI
          return (
            newProject.name !== prevProject.name ||
            newProject.displayName !== prevProject.displayName ||
            newProject.fullPath !== prevProject.fullPath ||
            JSON.stringify(newProject.sessionMeta) !== JSON.stringify(prevProject.sessionMeta) ||
            JSON.stringify(newProject.sessions) !== JSON.stringify(prevProject.sessions) ||
            JSON.stringify(newProject.cursorSessions) !== JSON.stringify(prevProject.cursorSessions)
          );
        }) || data.length !== prevProjects.length;

        // Only update if there are actual changes
        return hasChanges ? data : prevProjects;
      });

      // Don't auto-select any project - user should choose manually
    } catch (error) {
      console.error('Error fetching projects:', error);
    } finally {
      setIsLoadingProjects(false);
    }
  }, []);

  const refreshProjects = useCallback(async () => {
    try {
      const response = await api.projects();
      const freshProjects = await response.json();

      setProjects(prevProjects => {
        const hasChanges = freshProjects.some((newProject, index) => {
          const prevProject = prevProjects[index];
          if (!prevProject) return true;

          return (
            newProject.name !== prevProject.name ||
            newProject.displayName !== prevProject.displayName ||
            newProject.fullPath !== prevProject.fullPath ||
            JSON.stringify(newProject.sessionMeta) !== JSON.stringify(prevProject.sessionMeta) ||
            JSON.stringify(newProject.sessions) !== JSON.stringify(prevProject.sessions)
          );
        }) || freshProjects.length !== prevProjects.length;

        return hasChanges ? freshProjects : prevProjects;
      });

      return freshProjects;
    } catch (error) {
      console.error('Error refreshing projects:', error);
      return [];
    }
  }, []);

  const deleteProject = useCallback((projectName) => {
    setProjects(prevProjects =>
      prevProjects.filter(project => project.name !== projectName)
    );
  }, []);

  const updateProjectsFromWebSocket = useCallback((updatedProjects, selectedProject, selectedSession, activeSessions) => {
    // Session Protection: Allow additions but prevent changes during active conversations
    const hasActive = hasActiveSession(selectedSession, activeSessions);

    if (hasActive) {
      const currentAIMasterPath = currentAIMasterPathRef.current;
      const projectFilter = createProjectFilter(currentAIMasterPath);
      const filteredProjects = projectFilter.filterAIMasterProjects(updatedProjects);
      const currentProjects = projectsRef.current;

      const isAdditiveUpdate = isUpdateAdditive(currentProjects, filteredProjects, selectedProject, selectedSession);

      if (!isAdditiveUpdate) {
        return { shouldUpdate: false };
      }
    }

    // Update projects state with filtered data from WebSocket
    const currentAIMasterPath = currentAIMasterPathRef.current;
    const projectFilter = createProjectFilter(currentAIMasterPath);
    const filteredUpdatedProjects = projectFilter.filterAIMasterProjects(updatedProjects);
    setProjects(filteredUpdatedProjects);

    return { shouldUpdate: true, projects: filteredUpdatedProjects };
  }, []); // Using refs and imported utilities

  // Initialize projects on mount
  useEffect(() => {
    fetchProjects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    window.refreshProjects = fetchProjects;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    projects,
    selectedProject,
    setSelectedProject,
    isLoadingProjects,
    loadingProgress,
    setLoadingProgressWithTimeout,
    fetchProjects,
    refreshProjects,
    deleteProject,
    updateProjectsFromWebSocket
  };
};