import React, { useMemo, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';

import CollapsedSidebar from '@/components/CollapsedSidebar';
import MemoryDebugWindow from '@/components/debug/MemoryDebugWindow';
import GlobalSearch from '@/components/GlobalSearch';
import MainContent from '@/components/MainContent';
import MobileNav from '@/components/MobileNav';
import MobileSidebarOverlay from '@/components/MobileSidebarOverlay';
import Sidebar from '@/components/Sidebar';
import { VersionUpgradeModal } from '@/components/VersionUpgradeModal';
import { useWebSocketContext } from '@/contexts/useWebSocketContext';
import { useAppWebSocket } from '@/features/chat/hooks/useAppWebSocket';
import { useSessionHandlers } from '@/features/chat/hooks/useSessionHandlers';
import {
  useSessions,
  useSessionStatusPolling,
  type SessionStatus,
} from '@/features/chat/hooks/useSessions';
import QuickSettingsPanel from '@/features/settings/components/QuickSettingsPanel';
import Settings from '@/features/settings/components/Settings';
import { useSettings } from '@/features/settings/hooks/useSettings';
import { useAppUIState } from '@/hooks/useAppUIState';
import useDocumentTitle, {
  useVersionCheck,
  useBrowserNotification,
  useDeviceDetection,
} from '@/hooks/useAppUtilities';
import { useGlobalKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useMainContentProps } from '@/hooks/useMainContentProps';
import { useMemoryDebugAvailable } from '@/hooks/useMemoryDebug';
import { useProjects } from '@/hooks/useProjects';
import { useURLManagement } from '@/hooks/useURLManagement';

import type { ProjectViewModel, SessionListItem } from '@shared/models';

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

  // SessionListItem status polling (delay until initial project load completes)
  useSessionStatusPolling({ setSessionStatuses, enabled: !isLoadingProjects });

  // Global keyboard shortcuts
  useGlobalKeyboardShortcuts({ setShowGlobalSearch: setShowGlobalSearch });

  // Memory debug panel (dev only)
  const debugAvailable = useMemoryDebugAvailable();
  const [showDebug, setShowDebug] = useState(false);

  // SessionListItem handlers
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
    projects: projects,
    selectedProject: selectedProject,
    selectedSession: selectedSession,
    activeTab,
    setActiveTab,
    ws,
    sendMessage,
    messages: messages,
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
    updateProjectsFromWebSocket,
    selectedSession,
    selectedProject,
    activeSessions,
    setExternalMessageUpdate,
    setLoadingProgressWithTimeout
  );

  // Update browser title based on session state
  useDocumentTitle({
    selectedSession,
    sessionStatuses: sessionStatuses,
  });

  // Browser notifications for session state changes
  const { permission: notificationPermission } = useBrowserNotification({
    selectedSession,
    sessionStatuses: sessionStatuses,
    enabled: enableNotifications,
  });

  // MainContent props organization

  // Build sidebar session statuses by merging two sources:
  // 1. Polling API data (sessionStatuses) - tracks ALL active sessions across all projects
  // 2. WebSocket-based Sets (activeSessions, processingSessions) - tracks sessions in current tab
  // This ensures status indicators show on initial load (from polling) and update in real-time (from WebSocket)
  const sidebarSessionStatuses = useMemo(() => {
    const statuses: Record<string, SessionStatus> = {};

    // Start with polling API data (all active sessions)
    Object.entries(sessionStatuses).forEach(([id, status]) => {
      statuses[id] = status;
    });

    // Overlay WebSocket-based Sets (higher priority for current tab)
    for (const id of processingSessions) {
      statuses[id] = { status: 'running' };
    }
    for (const id of activeSessions) {
      if (!statuses[id]) {
        statuses[id] = { status: 'running' };
      }
    }

    return statuses;
  }, [activeSessions, processingSessions, sessionStatuses]);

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
                  projects={projects}
                  selectedProject={selectedProject}
                  selectedSession={selectedSession}
                  onProjectSelect={handleProjectSelect as (project: ProjectViewModel) => void}
                  onSessionSelect={handleSessionSelect as (session: SessionListItem) => void}
                  onNewSession={(projectName: string) => {
                    const project = projects.find((p) => p.name === projectName);
                    if (project) {
                      handleNewSession(project);
                    }
                  }}
                  onSessionDelete={handleSessionDeleteWrapper}
                  onProjectDelete={handleProjectDelete}
                  isLoading={isLoadingProjects}
                  loadingProgress={loadingProgress ?? wsLoadingProgress ?? undefined}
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
                  activeSessions={sidebarSessionStatuses}
                  onAcknowledgeSession={(sessionId: string) => {
                    setSessionStatuses((prev) => {
                      const updated = { ...prev };
                      delete updated[sessionId];
                      return updated;
                    });
                  }}
                  additionalSessions={additionalSessions}
                  loadingSessions={loadingSessions}
                  initialSessionsLoaded={initialSessionsLoaded}
                  currentTime={currentTime}
                  loadMoreSessions={
                    loadMoreSessions as (project: ProjectViewModel) => Promise<void>
                  }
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
            const project = projects.find((p) => p.name === projectName);
            if (project) {
              handleNewSession(project);
            }
          }}
          handleSessionDeleteWrapper={handleSessionDeleteWrapper}
          handleProjectDelete={handleProjectDelete}
          isLoadingProjects={isLoadingProjects}
          loadingProgress={loadingProgress ?? wsLoadingProgress ?? undefined}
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
          activeSessions={sidebarSessionStatuses}
          onAcknowledgeSession={(sessionId: string) => {
            setSessionStatuses((prev) => {
              const updated = { ...prev };
              delete updated[sessionId];
              return updated;
            });
          }}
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
          onToggle={(show) => setShowQuickSettings(show)}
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
        projects={projects}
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

      {/* Memory Debug FAB + Window (dev only) */}
      {debugAvailable && (
        <>
          {!showDebug && (
            <button
              onClick={() => setShowDebug(true)}
              title="Memory Debug"
              style={{
                position: 'fixed',
                right: 20,
                bottom: 20,
                width: 40,
                height: 40,
                borderRadius: '50%',
                background: '#1e1e1e',
                border: '1px solid #3c3c3c',
                color: '#007acc',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 99998,
                boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
                fontFamily: 'Menlo, Monaco, Consolas, monospace',
                fontSize: 16,
              }}
            >
              {'\u{1F41B}'}
            </button>
          )}
          {showDebug && <MemoryDebugWindow onClose={() => setShowDebug(false)} />}
        </>
      )}
    </div>
  );
}

export default AppContent;
