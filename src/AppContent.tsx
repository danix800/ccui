import React from 'react';
import { Outlet, useNavigate } from 'react-router-dom';

import CollapsedSidebar from './components/CollapsedSidebar';
import GlobalSearch from './components/GlobalSearch';
import MainContent from './components/MainContent';
import MobileNav from './components/MobileNav';
import MobileSidebarOverlay from './components/MobileSidebarOverlay';
import Sidebar from './components/Sidebar';
import { VersionUpgradeModal } from './components/VersionUpgradeModal';
import { useWebSocketContext } from './contexts/useWebSocketContext';
import { useAppWebSocket } from './features/chat/hooks/useAppWebSocket';
import { useSessionHandlers } from './features/chat/hooks/useSessionHandlers';
import { useSessions, useSessionStatusPolling } from './features/chat/hooks/useSessions';
import QuickSettingsPanel from './features/settings/components/QuickSettingsPanel';
import Settings from './features/settings/components/Settings';
import { useSettings } from './features/settings/hooks/useSettings';
import { useAppUIState } from './hooks/useAppUIState';
import useDocumentTitle, {
  useVersionCheck,
  useBrowserNotification,
  useDeviceDetection,
} from './hooks/useAppUtilities';
import { useGlobalKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useMainContentProps } from './hooks/useMainContentProps';
import { useProjects } from './hooks/useProjects';
import { useURLManagement } from './hooks/useURLManagement';

import type { ProjectViewModel as Project, SessionListItem as Session } from '../shared/models';

// Main App component with routing
function AppContent(): JSX.Element {
  // Keep useNavigate for future routing needs
  useNavigate();

  const { updateAvailable, latestVersion, currentVersion, releaseInfo } = useVersionCheck(
    'siteboon',
    'claudecodeui'
  );

  // Device detection
  const { isMobile, isPWA } = useDeviceDetection();

  // UI state management
  const {
    activeTab,
    setActiveTab,
    sidebarOpen,
    setSidebarOpen,
    isInputFocused,
    setIsInputFocused,
    externalMessageUpdate,
    setExternalMessageUpdate,
    externalProjectSelect,
    setExternalProjectSelect,
    externalSessionSelect,
    setExternalSessionSelect,
    clearExternalSelection,
  } = useAppUIState();

  // Use extracted hooks
  const {
    projects,
    selectedProject,
    setSelectedProject,
    isLoadingProjects,
    loadingProgress,
    setLoadingProgressWithTimeout,
    updateProjectsFromWebSocket,
    deleteProject: handleProjectDelete,
    refreshProjects: handleSidebarRefresh,
  } = useProjects();

  const {
    selectedSession,
    setSelectedSession,
    activeSessions,
    processingSessions,
    sessionStatuses,
    setSessionStatuses,
    handleSessionSelect: baseHandleSessionSelect,
    handleNewSession: baseHandleNewSession,
    handleSessionDelete,
    markSessionAsActive,
    markSessionAsInactive,
    markSessionAsProcessing,
    markSessionAsNotProcessing,
    replaceTemporarySession,
    additionalSessions,
    loadingSessions,
    initialSessionsLoaded,
    currentTime,
    loadMoreSessions,
  } = useSessions(projects, selectedProject);

  const {
    showSettings,
    setShowSettings,
    settingsInitialTab,
    showQuickSettings,
    setShowQuickSettings,
    autoExpandTools,
    setAutoExpandTools,
    showRawParameters,
    setShowRawParameters,
    showThinking,
    setShowThinking,
    autoScrollToBottom,
    setAutoScrollToBottom,
    sendByCtrlEnter,
    setSendByCtrlEnter,
    sidebarVisible,
    setSidebarVisible,
    sidebarWidth,
    enableNotifications,
    setEnableNotifications,
    isSplitEnabled,
    setIsSplitEnabled,
    showVersionModal,
    setShowVersionModal,
    showGlobalSearch,
    setShowGlobalSearch,
    isResizing,
    handleResizeStart,
    handleResizeDoubleClick,
  } = useSettings();

  const { ws, sendMessage, messages } = useWebSocketContext();

  // URL management
  useURLManagement({
    projects,
    selectedProject,
    setSelectedProject,
    setSelectedSession,
    selectedSession,
    setActiveTab,
    additionalSessions,
  });

  // Session status polling
  useSessionStatusPolling({ setSessionStatuses });

  // Global keyboard shortcuts
  useGlobalKeyboardShortcuts({ setShowGlobalSearch: setShowGlobalSearch as any });

  // Session handlers
  const { handleProjectSelect, handleSessionSelect, handleNewSession, handleSessionDeleteWrapper } =
    useSessionHandlers({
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
    });

  // MainContent props organization
  const { mainContentProps } = useMainContentProps({
    projects: projects as unknown as Project[],
    selectedProject: selectedProject as unknown as Project | null,
    selectedSession: selectedSession as unknown as Session | null,
    activeTab,
    setActiveTab,
    ws,
    sendMessage,
    messages: messages as any,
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
    clearExternalSelection,
  });

  // Use the WebSocket hook for handling messages
  const { loadingProgress: wsLoadingProgress } = useAppWebSocket(
    updateProjectsFromWebSocket as any,
    selectedSession as Session | null,
    selectedProject as any,
    activeSessions,
    setExternalMessageUpdate,
    setLoadingProgressWithTimeout
  );

  // Update browser title based on session state
  useDocumentTitle({
    selectedSession,
    sessionStatuses: sessionStatuses as any,
  });

  // Browser notifications for session state changes
  const { permission: notificationPermission } = useBrowserNotification({
    selectedSession,
    sessionStatuses: sessionStatuses as any,
    enabled: enableNotifications,
  });

  // MainContent props organization

  return (
    <div className="fixed inset-0 flex bg-background">
      <Outlet />
      {/* Fixed Desktop Sidebar */}
      {!isMobile && (
        <>
          <div
            className={`h-full flex-shrink-0 border-r border-border bg-card ${
              isResizing ? '' : 'transition-all duration-300'
            }`}
            style={{ width: sidebarVisible ? `${sidebarWidth}px` : '56px' }}
          >
            <div className="h-full overflow-hidden">
              {sidebarVisible ? (
                <Sidebar
                  projects={projects as unknown as Project[]}
                  selectedProject={selectedProject as unknown as Project | null}
                  selectedSession={selectedSession as unknown as Session | null}
                  onProjectSelect={handleProjectSelect as (project: Project) => void}
                  onSessionSelect={handleSessionSelect as (session: Session) => void}
                  onNewSession={(projectName: string) => {
                    const project = projects.find((p: Project) => p.name === projectName);
                    if (project) {
                      handleNewSession(project);
                    }
                  }}
                  onSessionDelete={handleSessionDeleteWrapper}
                  onProjectDelete={handleProjectDelete as any}
                  isLoading={isLoadingProjects}
                  loadingProgress={(loadingProgress ?? wsLoadingProgress ?? undefined) as any}
                  onRefresh={handleSidebarRefresh}
                  onShowSettings={() => setShowSettings(true)}
                  updateAvailable={updateAvailable}
                  latestVersion={latestVersion ?? undefined}
                  currentVersion={currentVersion ?? undefined}
                  releaseInfo={releaseInfo}
                  onShowVersionModal={() => setShowVersionModal(true)}
                  isPWA={isPWA}
                  isMobile={isMobile}
                  onToggleSidebar={() => setSidebarVisible(false)}
                  activeSessions={sessionStatuses}
                  additionalSessions={additionalSessions as unknown as Record<string, Session[]>}
                  loadingSessions={loadingSessions}
                  initialSessionsLoaded={initialSessionsLoaded}
                  currentTime={currentTime}
                  loadMoreSessions={loadMoreSessions as (project: Project) => Promise<void>}
                />
              ) : (
                <CollapsedSidebar
                  onExpandSidebar={() => setSidebarVisible(true)}
                  onShowSettings={() => setShowSettings(true)}
                  updateAvailable={updateAvailable}
                  onShowVersionModal={() => setShowVersionModal(true)}
                />
              )}
            </div>
          </div>
          {/* Sidebar Resize Handle */}
          {sidebarVisible && (
            <div
              className={`h-full w-1 cursor-col-resize flex-shrink-0 group ${
                isResizing ? 'bg-primary' : 'hover:bg-primary/50'
              }`}
              onMouseDown={handleResizeStart}
              onDoubleClick={handleResizeDoubleClick}
              title="拖动调整宽度，双击重置"
            >
              <div className={`h-full w-full ${isResizing ? '' : 'group-hover:bg-primary/30'}`} />
            </div>
          )}
        </>
      )}

      {/* Mobile Sidebar Overlay */}
      {isMobile && (
        <MobileSidebarOverlay
          sidebarOpen={sidebarOpen}
          setSidebarOpen={setSidebarOpen}
          projects={projects}
          selectedProject={selectedProject}
          selectedSession={selectedSession}
          handleProjectSelect={handleProjectSelect}
          handleSessionSelect={handleSessionSelect}
          handleNewSession={(projectName: string) => {
            const project = projects.find((p: Project) => p.name === projectName);
            if (project) {
              handleNewSession(project);
            }
          }}
          handleSessionDeleteWrapper={handleSessionDeleteWrapper}
          handleProjectDelete={handleProjectDelete as any}
          isLoadingProjects={isLoadingProjects}
          loadingProgress={(loadingProgress ?? wsLoadingProgress ?? undefined) as any}
          handleSidebarRefresh={handleSidebarRefresh}
          setShowSettings={setShowSettings}
          updateAvailable={updateAvailable}
          latestVersion={latestVersion ?? undefined}
          currentVersion={currentVersion ?? undefined}
          releaseInfo={releaseInfo}
          setShowVersionModal={setShowVersionModal}
          isPWA={isPWA}
          isMobile={isMobile}
          setSidebarVisible={setSidebarVisible}
          activeSessions={sessionStatuses}
          additionalSessions={additionalSessions}
          loadingSessions={loadingSessions}
          initialSessionsLoaded={initialSessionsLoaded}
          currentTime={currentTime}
          loadMoreSessions={loadMoreSessions}
        />
      )}

      {/* Main Content Area - Flexible */}
      <div
        className={`flex-1 flex flex-col min-w-0 ${isMobile && !isInputFocused ? 'pb-mobile-nav' : ''}`}
      >
        <MainContent {...mainContentProps} />
      </div>

      {/* Mobile Bottom Navigation */}
      {isMobile && (
        <MobileNav
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          isInputFocused={isInputFocused}
        />
      )}
      {/* Quick Settings Panel - Only show on chat tab */}
      {activeTab === 'chat' && (
        <QuickSettingsPanel
          isOpen={showQuickSettings}
          onToggle={(show) => setShowQuickSettings(show as any)}
          autoExpandTools={autoExpandTools}
          onAutoExpandChange={(show) => setAutoExpandTools(show)}
          showRawParameters={showRawParameters}
          onShowRawParametersChange={(show) => setShowRawParameters(show)}
          showThinking={showThinking}
          onShowThinkingChange={(show) => setShowThinking(show)}
          autoScrollToBottom={autoScrollToBottom}
          onAutoScrollChange={(scroll) => setAutoScrollToBottom(scroll)}
          sendByCtrlEnter={sendByCtrlEnter}
          onSendByCtrlEnterChange={(send) => setSendByCtrlEnter(send)}
          enableNotifications={enableNotifications}
          onEnableNotificationsChange={(enable) => setEnableNotifications(enable)}
          notificationPermission={notificationPermission || undefined}
          onRequestNotificationPermission={() => {
            if ('Notification' in window) {
              Notification.requestPermission();
            }
          }}
          isMobile={isMobile}
        />
      )}

      {/* Settings Modal */}
      <Settings
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        projects={projects as any}
        initialTab={settingsInitialTab}
      />

      {/* Version Upgrade Modal */}
      <VersionUpgradeModal
        showVersionModal={showVersionModal}
        setShowVersionModal={setShowVersionModal}
        currentVersion={currentVersion}
        latestVersion={latestVersion}
        releaseInfo={releaseInfo}
      />

      {/* Global Search Modal */}
      <GlobalSearch isOpen={showGlobalSearch} onClose={() => setShowGlobalSearch(false)} />
    </div>
  );
}

export default AppContent;
