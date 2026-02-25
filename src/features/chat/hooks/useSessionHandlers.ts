import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';

import type { ProjectViewModel, SessionListItem as Session } from '@shared/models';

// Alias for backward compatibility - components expect 'id' field
type Project = ProjectViewModel;

interface SessionSelectResult {
  isExternal?: boolean;
  activeTab?: string;
}

interface UseSessionHandlersProps {
  isSplitEnabled: boolean;
  activeTab: string;
  isMobile: boolean;
  setExternalProjectSelect: (project: Project) => void;
  setExternalSessionSelect: (session: Session) => void;
  setSelectedProject: (project: Project | null) => void;
  setSelectedSession: (session: Session | null) => void;
  setSidebarOpen: (open: boolean) => void;
  setActiveTab: (tab: string) => void;
  baseHandleSessionSelect: (
    session: Session,
    isSplitEnabled: boolean,
    activeTab: string,
    isMobile: boolean,
    setSidebarOpen: (open: boolean) => void
  ) => SessionSelectResult;
  baseHandleNewSession: (
    project: Project,
    setActiveTab: (tab: string) => void,
    isMobile: boolean,
    setSidebarOpen: (open: boolean) => void
  ) => void;
  handleSessionDelete: (sessionId: string, callback: (setter: unknown) => void) => void;
}

interface UseSessionHandlersReturn {
  handleProjectSelect: (project: Project) => void;
  handleSessionSelect: (session: Session) => void;
  handleNewSession: (project: Project) => void;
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
    (project: Project) => {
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
    (session: Session) => {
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
    (project: Project) => {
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
