import { useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';

import type { InboundWsEventWithMeta } from '@/utils/websocket';
import type { SessionListItem, WsCommand, ProjectViewModel } from '@shared/models';

interface MainContentPropsData {
  projects: ProjectViewModel[];
  selectedProject: ProjectViewModel | null;
  selectedSession: SessionListItem | null;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  ws: WebSocket | null;
  sendMessage: (message: WsCommand) => void;
  messages: InboundWsEventWithMeta[];
  isMobile: boolean;
  isPWA: boolean;
  onMenuClick: () => void;
  isLoading: boolean;
  onInputFocusChange: (focused: boolean) => void;
  onSessionActive: (
    sessionId: string,
    context?: { projectName?: string; session?: SessionListItem }
  ) => void;
  onSessionInactive: (sessionId: string) => void;
  onSessionProcessing: (sessionId: string) => void;
  onSessionNotProcessing: (sessionId: string) => void;
  processingSessions: Set<string>;
  // The actual function from useSessions takes just the real session ID
  onReplaceTemporarySession: (realSessionId: string) => void;
  onNavigateToSession: (projectId: string, sessionId: string) => void;
  onShowSettings: () => void;
  autoExpandTools: boolean;
  showRawParameters: boolean;
  showBashOutput: boolean;
  showThinking: boolean;
  autoScrollToBottom: boolean;
  sendByCtrlEnter: boolean;
  inputAutoHide?: boolean;
  externalMessageUpdate: number;
  isSplitEnabled: boolean;
  onSplitChange: (enabled: boolean) => void;
  externalProjectSelect: ProjectViewModel | null;
  externalSessionSelect: SessionListItem | null;
  onExternalSelectHandled: () => void;
}

interface UseMainContentPropsParams {
  projects: ProjectViewModel[];
  selectedProject: ProjectViewModel | null;
  selectedSession: SessionListItem | null;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  ws: WebSocket | null;
  sendMessage: (message: WsCommand) => void;
  messages: InboundWsEventWithMeta[];
  isMobile: boolean;
  isPWA: boolean;
  setSidebarOpen: (open: boolean) => void;
  setSelectedProject: (project: ProjectViewModel) => void;
  isLoadingProjects: boolean;
  setIsInputFocused: (focused: boolean) => void;
  markSessionAsActive: (
    sessionId: string,
    context?: { projectName?: string; session?: SessionListItem }
  ) => void;
  markSessionAsInactive: (sessionId: string) => void;
  markSessionAsProcessing: (sessionId: string) => void;
  markSessionAsNotProcessing: (sessionId: string) => void;
  processingSessions: Set<string>;
  // The actual function from useSessions takes just the real session ID
  replaceTemporarySession: (realSessionId: string) => void;
  setShowSettings: (show: boolean) => void;
  autoExpandTools: boolean;
  showRawParameters: boolean;
  showBashOutput: boolean;
  showThinking: boolean;
  autoScrollToBottom: boolean;
  sendByCtrlEnter: boolean;
  inputAutoHide?: boolean;
  externalMessageUpdate: number;
  isSplitEnabled: boolean;
  setIsSplitEnabled: (enabled: boolean) => void;
  externalProjectSelect: ProjectViewModel | null;
  externalSessionSelect: SessionListItem | null;
  clearExternalSelection: () => void;
}

interface UseMainContentPropsReturn {
  mainContentProps: MainContentPropsData;
}

/**
 * Hook for organizing MainContent component props
 * Groups related props and callbacks for cleaner component composition
 */
export function useMainContentProps({
  projects,
  selectedProject,
  selectedSession,
  activeTab,
  setActiveTab,
  ws,
  sendMessage,
  messages,
  isMobile,
  isPWA,
  setSidebarOpen,
  setSelectedProject,
  isLoadingProjects,
  setIsInputFocused,
  markSessionAsActive,
  markSessionAsInactive,
  markSessionAsProcessing,
  markSessionAsNotProcessing,
  processingSessions,
  replaceTemporarySession,
  setShowSettings,
  autoExpandTools,
  showRawParameters,
  showBashOutput,
  showThinking,
  autoScrollToBottom,
  sendByCtrlEnter,
  inputAutoHide,
  externalMessageUpdate,
  isSplitEnabled,
  setIsSplitEnabled,
  externalProjectSelect,
  externalSessionSelect,
  clearExternalSelection,
}: UseMainContentPropsParams): UseMainContentPropsReturn {
  const navigate = useNavigate();

  const onMenuClick = useCallback(() => setSidebarOpen(true), [setSidebarOpen]);
  // When called with a non-empty projectId (path or name), set the project context first
  // so cross-project session refs (e.g. SessionRefBadge) land on the right project.
  // Callers that pass '' retain the legacy behavior (just navigate by sessionId).
  const onNavigateToSession = useCallback(
    (projectId: string, sessionId: string) => {
      if (projectId) {
        const project = projects.find((p) => p.path === projectId || p.name === projectId);
        if (project && project.path !== selectedProject?.path) {
          setSelectedProject(project);
        }
      }
      navigate(`/session/${sessionId}`);
    },
    [navigate, projects, selectedProject?.path, setSelectedProject]
  );
  const onShowSettings = useCallback(() => setShowSettings(true), [setShowSettings]);

  const mainContentProps = useMemo(
    () => ({
      projects,
      selectedProject,
      selectedSession,
      activeTab,
      setActiveTab,
      ws,
      sendMessage,
      messages,
      isMobile,
      isPWA,
      onMenuClick,
      isLoading: isLoadingProjects,
      onInputFocusChange: setIsInputFocused,
      onSessionActive: markSessionAsActive,
      onSessionInactive: markSessionAsInactive,
      onSessionProcessing: markSessionAsProcessing,
      onSessionNotProcessing: markSessionAsNotProcessing,
      processingSessions,
      onReplaceTemporarySession: replaceTemporarySession,
      onNavigateToSession,
      onShowSettings,
      autoExpandTools,
      showRawParameters,
      showBashOutput,
      showThinking,
      autoScrollToBottom,
      sendByCtrlEnter,
      inputAutoHide,
      externalMessageUpdate,
      isSplitEnabled,
      onSplitChange: setIsSplitEnabled,
      externalProjectSelect,
      externalSessionSelect,
      onExternalSelectHandled: clearExternalSelection,
    }),
    [
      projects,
      selectedProject,
      selectedSession,
      activeTab,
      setActiveTab,
      ws,
      sendMessage,
      messages,
      isMobile,
      isPWA,
      onMenuClick,
      isLoadingProjects,
      setIsInputFocused,
      markSessionAsActive,
      markSessionAsInactive,
      markSessionAsProcessing,
      markSessionAsNotProcessing,
      processingSessions,
      replaceTemporarySession,
      onNavigateToSession,
      onShowSettings,
      autoExpandTools,
      showRawParameters,
      showBashOutput,
      showThinking,
      autoScrollToBottom,
      sendByCtrlEnter,
      inputAutoHide,
      externalMessageUpdate,
      isSplitEnabled,
      setIsSplitEnabled,
      externalProjectSelect,
      externalSessionSelect,
      clearExternalSelection,
    ]
  );

  return { mainContentProps };
}
