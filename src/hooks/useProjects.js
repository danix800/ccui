import { useState, useEffect, useCallback, useRef } from 'react';
import { api, authenticatedFetch } from '../utils/api';

/**
 * Custom hook for managing projects state and operations
 * Handles project loading, refreshing, filtering, and selection logic
 */
export const useProjects = () => {
  const [projects, setProjects] = useState([]);
  const [selectedProject, setSelectedProject] = useState(null);
  const [isLoadingProjects, setIsLoadingProjects] = useState(true);
  const [loadingProgress, setLoadingProgress] = useState(null); // { phase, current, total, currentProject }

  // Ref to track loading progress timeout for cleanup
  const loadingProgressTimeoutRef = useRef(null);

  // Ref to store current AI Master workspace path for filtering
  const currentAIMasterPathRef = useRef(null);

  // Ref to access current projects without creating callback dependency
  // This prevents infinite loop when updateProjectsFromWebSocket is used in useEffect
  const projectsRef = useRef(projects);
  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  // Helper function to determine if an update is purely additive (new sessions/projects)
  // vs modifying existing selected items that would interfere with active conversations
  const isUpdateAdditive = useCallback((currentProjects, updatedProjects, selectedProject, selectedSession) => {
    if (!selectedProject || !selectedSession) {
      // No active session to protect, allow all updates
      return true;
    }

    // Find the selected project in both current and updated data
    const currentSelectedProject = currentProjects?.find(p => p.name === selectedProject.name);
    const updatedSelectedProject = updatedProjects?.find(p => p.name === selectedProject.name);

    if (!currentSelectedProject || !updatedSelectedProject) {
      // Project structure changed significantly, not purely additive
      return false;
    }

    // Find the selected session in both current and updated project data
    const currentSelectedSession = currentSelectedProject.sessions?.find(s => s.id === selectedSession.id);
    const updatedSelectedSession = updatedSelectedProject.sessions?.find(s => s.id === selectedSession.id);

    if (!currentSelectedSession || !updatedSelectedSession) {
      // Selected session was deleted or significantly changed, not purely additive
      return false;
    }

    // Check if the selected session's content has changed (modification vs addition)
    // Compare key fields that would affect the loaded chat interface
    const sessionUnchanged =
      currentSelectedSession.id === updatedSelectedSession.id &&
      currentSelectedSession.title === updatedSelectedSession.title &&
      currentSelectedSession.created_at === updatedSelectedSession.created_at &&
      currentSelectedSession.updated_at === updatedSelectedSession.updated_at;

    // This is considered additive if the selected session is unchanged
    // (new sessions may have been added elsewhere, but active session is protected)
    return sessionUnchanged;
  }, []);

  // Filter out AI Master projects from other worktrees
  // Only keep the current server's AI Master project
  const filterAIMasterProjects = useCallback((projectsList) => {
    const AI_MASTER_PATH_MARKER = '.claude-code-ui/ai-master';
    const currentAIMasterPath = currentAIMasterPathRef.current;

    return projectsList.filter(p => {
      const projectPath = p.path || p.fullPath || '';
      if (projectPath.includes(AI_MASTER_PATH_MARKER)) {
        // This is an AI Master project - only keep current server's AI Master
        return currentAIMasterPath && projectPath === currentAIMasterPath;
      }
      return true;
    });
  }, []);

  const fetchProjects = useCallback(async () => {
    try {
      // Generate new load ID for this fetch operation
      const loadId = generateLoadId();
      setCurrentLoadId(loadId);

      setIsLoadingProjects(true);
      const response = await api.projects();
      let data = await response.json();

      // Get current server's AI Master workspace path and store in ref
      const AI_MASTER_PATH_MARKER = '.claude-code-ui/ai-master';

      try {
        const aiMasterResponse = await authenticatedFetch('/api/ai-master/workspace');
        if (aiMasterResponse.ok) {
          const aiMasterInfo = await aiMasterResponse.json();
          currentAIMasterPathRef.current = aiMasterInfo.workspacePath;
        }
      } catch (error) {
        // AI Master workspace not ready yet - this is expected on first load
      }

      // Filter out AI Master projects that don't belong to current server
      // and check if current server's AI Master exists
      const currentAIMasterPath = currentAIMasterPathRef.current;
      let hasCurrentAIMaster = false;
      data = data.filter(p => {
        const projectPath = p.path || p.fullPath || '';
        if (projectPath.includes(AI_MASTER_PATH_MARKER)) {
          // This is an AI Master project - only keep current server's AI Master
          if (currentAIMasterPath && projectPath === currentAIMasterPath) {
            hasCurrentAIMaster = true;
            return true;
          }
          // Filter out other worktree's AI Master
          return false;
        }
        return true;
      });

      // If current server's AI Master not in list, add virtual entry
      if (currentAIMasterPath && !hasCurrentAIMaster) {
        data.unshift({
          name: currentAIMasterPath.replace(/\//g, '-').replace(/^-/, ''),
          displayName: 'AI Master',
          fullPath: currentAIMasterPath,
          path: currentAIMasterPath,
          sessions: [],
          sessionMeta: { hasMore: false },
          isVirtual: true  // Mark as virtual until first real session
        });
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
  }, [generateLoadId]);

  const refreshProjects = useCallback(async () => {
    // Refresh only the sessions for all projects, don't change selected state
    try {
      const response = await api.projects();
      const freshProjects = await response.json();

      // Optimize to preserve object references and minimize re-renders
      setProjects(prevProjects => {
        // Check if projects data has actually changed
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
      return []; // Return empty array on error
    }
  }, []);

  const deleteProject = useCallback((projectName) => {
    // Update projects state locally instead of full refresh
    setProjects(prevProjects =>
      prevProjects.filter(project => project.name !== projectName)
    );
  }, []);

  const updateProjectsFromWebSocket = useCallback((updatedProjects, selectedProject, selectedSession, activeSessions) => {
    // Session Protection Logic: Allow additions but prevent changes during active conversations
    // This allows new sessions/projects to appear in sidebar while protecting active chat messages
    // We check for two types of active sessions:
    // 1. Existing sessions: selectedSession.id exists in activeSessions
    // 2. New sessions: temporary "new-session-*" identifiers in activeSessions (before real session ID is received)
    const hasActiveSession = (selectedSession && activeSessions.has(selectedSession.id)) ||
                             (activeSessions.size > 0 && Array.from(activeSessions).some(id => id.startsWith('new-session-')));

    if (hasActiveSession) {
      // Allow updates but be selective: permit additions, prevent changes to existing items
      const filteredProjects = filterAIMasterProjects(updatedProjects);
      // Use ref to access current projects without creating dependency loop
      const currentProjects = projectsRef.current;

      // Check if this is purely additive (new sessions/projects) vs modification of existing ones
      const isAdditiveUpdate = isUpdateAdditive(currentProjects, filteredProjects, selectedProject, selectedSession);

      if (!isAdditiveUpdate) {
        // Skip updates that would modify existing selected session/project
        return { shouldUpdate: false };
      }
      // Continue with additive updates below
    }

    // Update projects state with the new data from WebSocket
    // Filter out AI Master projects from other worktrees
    const filteredUpdatedProjects = filterAIMasterProjects(updatedProjects);
    setProjects(filteredUpdatedProjects);

    return { shouldUpdate: true, projects: filteredUpdatedProjects };
  }, [filterAIMasterProjects, isUpdateAdditive]); // Removed 'projects' from dependencies - using projectsRef instead

  // Initialize projects on mount
  useEffect(() => {
    fetchProjects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cleanup loading progress timeout
  useEffect(() => {
    return () => {
      if (loadingProgressTimeoutRef.current) {
        clearTimeout(loadingProgressTimeoutRef.current);
        loadingProgressTimeoutRef.current = null;
      }
    };
  }, []);

  // Expose fetchProjects globally for component access
  useEffect(() => {
    window.refreshProjects = fetchProjects;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setLoadingProgressWithTimeout = useCallback((progress) => {
    if (loadingProgressTimeoutRef.current) {
      clearTimeout(loadingProgressTimeoutRef.current);
      loadingProgressTimeoutRef.current = null;
    }
    setLoadingProgress(progress);
    if (progress?.phase === 'complete') {
      loadingProgressTimeoutRef.current = setTimeout(() => {
        setLoadingProgress(null);
        loadingProgressTimeoutRef.current = null;
      }, 500);
    }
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
    updateProjectsFromWebSocket,
    filterAIMasterProjects,
    isUpdateAdditive
  };
};