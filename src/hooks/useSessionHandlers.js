import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * Hook for managing session interaction handlers
 * Handles project selection, session selection, and session creation with split view logic
 */
export function useSessionHandlers({
  isSplitEnabled,
  activeTab,
  isMobile,
  setExternalProjectSelect,
  setExternalSessionSelect,
  setSelectedProject,
  setSelectedSession,
  setSidebarOpen,
  setActiveTab,
  baseHandleSessionSelect,
  baseHandleNewSession,
  handleSessionDelete
}) {
  const navigate = useNavigate();

  const handleProjectSelect = useCallback((project) => {
    // When split mode is enabled, route to focused panel instead of global state
    if (isSplitEnabled && activeTab === 'chat') {
      setExternalProjectSelect(project);
      if (isMobile) {
        setSidebarOpen(false);
      }
      return;
    }

    setSelectedProject(project);
    setSelectedSession(null);
    navigate('/');
    if (isMobile) {
      setSidebarOpen(false);
    }
  }, [isSplitEnabled, activeTab, isMobile, setSelectedProject, setSelectedSession, navigate, setExternalProjectSelect, setSidebarOpen]);

  const handleSessionSelect = useCallback((session) => {
    const result = baseHandleSessionSelect(session, isSplitEnabled, activeTab, isMobile, setSidebarOpen);

    if (result.isExternal) {
      setExternalSessionSelect(session);
      return;
    }

    if (result.activeTab) {
      setActiveTab(result.activeTab);
    }
  }, [baseHandleSessionSelect, isSplitEnabled, activeTab, isMobile, setExternalSessionSelect, setActiveTab]);

  const handleNewSession = useCallback((project) => {
    baseHandleNewSession(project, setActiveTab, isMobile, setSidebarOpen);
    setSelectedProject(project);
    setSelectedSession(null);
  }, [baseHandleNewSession, setSelectedProject, setSelectedSession, setActiveTab]);

  const handleSessionDeleteWrapper = useCallback((sessionId) => {
    handleSessionDelete(sessionId, (setter) => {
      // The hook doesn't need the setter - it uses the projects from the hook
    });
  }, [handleSessionDelete]);

  return {
    handleProjectSelect,
    handleSessionSelect,
    handleNewSession,
    handleSessionDeleteWrapper
  };
}