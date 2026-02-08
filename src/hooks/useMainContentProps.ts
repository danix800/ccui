import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';


interface UseMainContentPropsReturn {
  mainContentProps: any;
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
  showThinking,
  autoScrollToBottom,
  sendByCtrlEnter,
  externalMessageUpdate,
  isSplitEnabled,
  setIsSplitEnabled,
  externalProjectSelect,
  externalSessionSelect,
  clearExternalSelection
}): UseMainContentPropsReturn {
  const navigate = useNavigate();

  const mainContentProps = {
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
    onMenuClick: useCallback(() => setSidebarOpen(true), [setSidebarOpen]),
    isLoading: isLoadingProjects,
    onInputFocusChange: setIsInputFocused,
    onSessionActive: markSessionAsActive,
    onSessionInactive: markSessionAsInactive,
    onSessionProcessing: markSessionAsProcessing,
    onSessionNotProcessing: markSessionAsNotProcessing,
    processingSessions,
    onReplaceTemporarySession: replaceTemporarySession,
    onNavigateToSession: useCallback((sessionId) => navigate(`/session/${sessionId}`), [navigate]),
    onShowSettings: useCallback(() => setShowSettings(true), [setShowSettings]),
    autoExpandTools,
    showRawParameters,
    showThinking,
    autoScrollToBottom,
    sendByCtrlEnter,
    externalMessageUpdate,
    isSplitEnabled,
    onSplitChange: setIsSplitEnabled,
    externalProjectSelect,
    externalSessionSelect,
    onExternalSelectHandled: clearExternalSelection
  };

  return { mainContentProps };
}