/*
 * App.tsx - Main Application Component with Session Protection System
 *
 * SESSION PROTECTION SYSTEM OVERVIEW:
 * ===================================
 *
 * Problem: Automatic project updates from WebSocket would refresh the sidebar and clear chat messages
 * during active conversations, creating a poor user experience.
 *
 * Solution: Track "active sessions" and pause project updates during conversations.
 *
 * How it works:
 * 1. When user sends message → session marked as "active"
 * 2. Project updates are skipped while session is active
 * 3. When conversation completes/aborts → session marked as "inactive"
 * 4. Project updates resume normally
 *
 * Handles both existing sessions (with real IDs) and new sessions (with temporary IDs).
 */

import React from 'react';
import { BrowserRouter as Router, Routes, Route, useNavigate } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import MainContent from './components/MainContent';
import MobileNav from './components/MobileNav';
import MobileSidebarOverlay from './components/MobileSidebarOverlay';
import Settings from './features/settings/components/Settings';
import QuickSettingsPanel from './features/settings/components/QuickSettingsPanel';
import GlobalSearch from './components/GlobalSearch';
import CollapsedSidebar from './components/CollapsedSidebar';
import { VersionUpgradeModal } from './components/VersionUpgradeModal';
import type { Project } from './types/components';

// Global interface extensions
declare global {
  interface Window {
    __ROUTER_BASENAME__?: string;
    refreshProjects?: () => void;
  }
}

import { ThemeProvider } from './contexts/ThemeContext';
import { AuthProvider } from './contexts/AuthContext';
import { TaskMasterProvider } from './features/taskmaster/contexts/TaskMasterContext';
import { TasksSettingsProvider } from './features/taskmaster/contexts/TasksSettingsContext';
import { WebSocketProvider, useWebSocketContext } from './contexts/WebSocketContext';
import ProtectedRoute from './components/ProtectedRoute';
import useDocumentTitle, {
  useVersionCheck,
  useBrowserNotification,
  useDeviceDetection,
} from './hooks/useAppUtilities';
import { useProjects } from './hooks/useProjects';
import { useSessions, useSessionStatusPolling } from './features/chat/hooks/useSessions';
import { useSettings } from './features/settings/hooks/useSettings';
import { useAppWebSocket } from './features/chat/hooks/useAppWebSocket';
import { useURLManagement } from './hooks/useURLManagement';
import { useGlobalKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useAppUIState } from './hooks/useAppUIState';
import { useSessionHandlers } from './features/chat/hooks/useSessionHandlers';
import { useMainContentProps } from './hooks/useMainContentProps';
import { useQuickSettingsPanelProps } from './features/settings/hooks/useQuickSettingsPanelProps';
import { I18nextProvider, useTranslation } from 'react-i18next';
import i18n from './i18n/config.js';

// Main App component with routing
function AppContent(): JSX.Element {
  const navigate = useNavigate();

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
    updateSelectedSessionFromProject,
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
    openSettings,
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
    setSidebarWidth,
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
    handleResizeMove,
    handleResizeEnd,
    handleResizeDoubleClick,
  } = useSettings();

  const { ws, sendMessage, messages } = useWebSocketContext();

  // URL management
  useURLManagement({
    projects,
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
    projects,
    selectedProject,
    selectedSession,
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
    selectedSession,
    selectedProject as any,
    activeSessions,
    setExternalMessageUpdate
  );

  // Update browser title based on session state
  useDocumentTitle({
    selectedSession,
    sessionStatuses: sessionStatuses as any,
  });

  // Browser notifications for session state changes
  const { permission: notificationPermission, requestPermission } = useBrowserNotification({
    selectedSession,
    sessionStatuses: sessionStatuses as any,
    enabled: enableNotifications,
  });

  // MainContent props organization

  return (
    <div className="fixed inset-0 flex bg-background">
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
                  onProjectSelect={handleProjectSelect}
                  onSessionSelect={handleSessionSelect}
                  onNewSession={(projectName: string) => {
                    const project = projects.find((p: Project) => p.name === projectName);
                    if (project)
                      baseHandleNewSession(project, setActiveTab, isMobile, setSidebarOpen);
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
                  additionalSessions={additionalSessions}
                  loadingSessions={loadingSessions}
                  initialSessionsLoaded={initialSessionsLoaded}
                  currentTime={currentTime}
                  loadMoreSessions={loadMoreSessions}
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
            if (project) baseHandleNewSession(project, setActiveTab, isMobile, setSidebarOpen);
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

// Root App component with router
function App(): JSX.Element {
  return (
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <AuthProvider>
          <WebSocketProvider>
            <TasksSettingsProvider>
              <TaskMasterProvider>
                <ProtectedRoute>
                  <Router
                    basename={window.__ROUTER_BASENAME__ || ''}
                    future={{
                      v7_startTransition: true,
                      v7_relativeSplatPath: true,
                    }}
                  >
                    <Routes>
                      <Route path="/" element={<AppContent />} />
                      <Route path="/session/:sessionId" element={<AppContent />} />
                    </Routes>
                  </Router>
                </ProtectedRoute>
              </TaskMasterProvider>
            </TasksSettingsProvider>
          </WebSocketProvider>
        </AuthProvider>
      </ThemeProvider>
    </I18nextProvider>
  );
}

export default App;
