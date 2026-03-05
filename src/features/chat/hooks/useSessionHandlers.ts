import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';

import type { ProjectViewModel, SessionListItem } from '@shared/models';

interface SessionSelectResult {
  isExternal?: boolean;
  activeTab?: string;
}

interface UseSessionHandlersProps {
  isSplitEnabled: boolean;
  activeTab: string;
  isMobile: boolean;
  setExternalProjectSelect: (project: ProjectViewModel) => void;
  setExternalSessionSelect: (session: SessionListItem) => void;
  setSelectedProject: (project: ProjectViewModel | null) => void;
  setSelectedSession: (session: SessionListItem | null) => void;
  setSidebarOpen: (open: boolean) => void;
  setActiveTab: (tab: string) => void;
  baseHandleSessionSelect: (
    session: SessionListItem,
    isSplitEnabled: boolean,
    activeTab: string,
    isMobile: boolean,
    setSidebarOpen: (open: boolean) => void
  ) => SessionSelectResult;
  baseHandleNewSession: (
    project: ProjectViewModel,
    setActiveTab: (tab: string) => void,
    isMobile: boolean,
    setSidebarOpen: (open: boolean) => void
  ) => void;
  handleSessionDelete: (sessionId: string, callback: (setter: unknown) => void) => void;
}

interface UseSessionHandlersReturn {
  handleProjectSelect: (project: ProjectViewModel) => void;
  handleSessionSelect: (session: SessionListItem) => void;
  handleNewSession: (project: ProjectViewModel) => void;
  handleSessionDeleteWrapper: (sessionId: string) => void;
}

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
  handleSessionDelete,
}: UseSessionHandlersProps): UseSessionHandlersReturn {
  const navigate = useNavigate();

  const handleProjectSelect = useCallback(
    (project: ProjectViewModel) => {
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
    },
    [
      isSplitEnabled,
      activeTab,
      isMobile,
      setSelectedProject,
      setSelectedSession,
      navigate,
      setExternalProjectSelect,
      setSidebarOpen,
    ]
  );

  const handleSessionSelect = useCallback(
    (session: SessionListItem) => {
      const result = baseHandleSessionSelect(
        session,
        isSplitEnabled,
        activeTab,
        isMobile,
        setSidebarOpen
      );

      if (result.isExternal) {
        setExternalSessionSelect(session);
        return;
      }

      if (result.activeTab) {
        setActiveTab(result.activeTab);
      }
    },
    [
      baseHandleSessionSelect,
      isSplitEnabled,
      activeTab,
      isMobile,
      setExternalSessionSelect,
      setActiveTab,
      setSidebarOpen,
    ]
  );

  const handleNewSession = useCallback(
    (project: ProjectViewModel) => {
      baseHandleNewSession(project, setActiveTab, isMobile, setSidebarOpen);
      setSelectedProject(project);
    },
    [baseHandleNewSession, setSelectedProject, setActiveTab, isMobile, setSidebarOpen]
  );

  const handleSessionDeleteWrapper = useCallback(
    (sessionId: string) => {
      handleSessionDelete(sessionId, (_setter: unknown) => {
        // The hook doesn't need the setter - it uses the projects from the hook
      });
    },
    [handleSessionDelete]
  );

  return {
    handleProjectSelect,
    handleSessionSelect,
    handleNewSession,
    handleSessionDeleteWrapper,
  };
}
