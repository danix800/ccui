/*
 * App.jsx - Main Application Component with Session Protection System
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

import React, { useState, useEffect, useCallback } from 'react';
import { BrowserRouter as Router, Routes, Route, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Settings as SettingsIcon, Sparkles } from 'lucide-react';
import Sidebar from './components/Sidebar';
import MainContent from './components/MainContent';
import MobileNav from './components/MobileNav';
import Settings from './components/Settings';
import QuickSettingsPanel from './components/QuickSettingsPanel';
import GlobalSearch from './components/GlobalSearch';
import { VersionUpgradeModal } from './components/VersionUpgradeModal';

import { ThemeProvider } from './contexts/ThemeContext';
import { AuthProvider } from './contexts/AuthContext';
import { TaskMasterProvider } from './contexts/TaskMasterContext';
import { TasksSettingsProvider } from './contexts/TasksSettingsContext';
import { WebSocketProvider, useWebSocketContext } from './contexts/WebSocketContext';
import ProtectedRoute from './components/ProtectedRoute';
import { useVersionCheck } from './hooks/useVersionCheck';
import { useProjects } from './hooks/useProjects';
import { useSessions } from './hooks/useSessions';
import { useSettings } from './hooks/useSettings';
import { useAppWebSocket } from './hooks/useAppWebSocket';
import useDocumentTitle from './hooks/useDocumentTitle';
import useBrowserNotification from './hooks/useBrowserNotification';
import { api } from './utils/api';
import { I18nextProvider, useTranslation } from 'react-i18next';
import i18n from './i18n/config.js';


// Main App component with routing
function AppContent() {
  const navigate = useNavigate();
  const { sessionId } = useParams();
  const [searchParams] = useSearchParams();
  const { t } = useTranslation('common');

  const { updateAvailable, latestVersion, currentVersion, releaseInfo } = useVersionCheck('siteboon', 'claudecodeui');

  // Use extracted hooks
  const {
    projects,
    selectedProject,
    setSelectedProject,
    isLoadingProjects,
    loadingProgress,
    updateProjectsFromWebSocket,
    deleteProject: handleProjectDelete,
    refreshProjects: handleSidebarRefresh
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
    updateSelectedSessionFromProject
  } = useSessions();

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
    handleResizeDoubleClick
  } = useSettings();

  // Local state
  const [activeTab, setActiveTab] = useState('chat'); // 'chat' or 'files'
  const [isMobile, setIsMobile] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [isPWA, setIsPWA] = useState(false);

  // External Message Update Trigger: Incremented when external CLI modifies current session's JSONL
  // Triggers ChatInterface to reload messages without switching sessions
  const [externalMessageUpdate, setExternalMessageUpdate] = useState(0);

  // External selection state for split view: routes sidebar clicks to focused panel
  const [externalProjectSelect, setExternalProjectSelect] = useState(null);
  const [externalSessionSelect, setExternalSessionSelect] = useState(null);

  const { ws, sendMessage, messages } = useWebSocketContext();

  // Use the WebSocket hook for handling messages
  const { loadingProgress: wsLoadingProgress } = useAppWebSocket(
    updateProjectsFromWebSocket,
    selectedSession,
    selectedProject,
    activeSessions,
    setExternalMessageUpdate
  );

  // Clear external selection after it's been handled by SplitSessionView
  const clearExternalSelection = useCallback(() => {
    setExternalProjectSelect(null);
    setExternalSessionSelect(null);
  }, []);

  // Update browser title based on session state
  useDocumentTitle({
    selectedSession,
    sessionStatuses,
  });

  // Browser notifications for session state changes
  const { permission: notificationPermission, requestPermission } = useBrowserNotification({
    selectedSession,
    sessionStatuses,
    enabled: enableNotifications,
  });

  // Adapt session handlers for local state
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
  }, [isSplitEnabled, activeTab, isMobile, setSelectedProject, setSelectedSession, navigate]);

  const handleSessionSelect = useCallback((session) => {
    const result = baseHandleSessionSelect(session, isSplitEnabled, activeTab, isMobile, setSidebarOpen);

    if (result.isExternal) {
      setExternalSessionSelect(session);
      return;
    }

    if (result.activeTab) {
      setActiveTab(result.activeTab);
    }
  }, [baseHandleSessionSelect, isSplitEnabled, activeTab, isMobile]);

  const handleNewSession = useCallback((project) => {
    baseHandleNewSession(project, setActiveTab, isMobile, setSidebarOpen);
    setSelectedProject(project);
    setSelectedSession(null);
  }, [baseHandleNewSession, setSelectedProject, setSelectedSession]);

  const handleSessionDeleteWrapper = useCallback((sessionId) => {
    handleSessionDelete(sessionId, (setter) => {
      // The hook doesn't need the setter - it uses the projects from the hook
    });
  }, [handleSessionDelete]);

  // Expose openSettings function globally for component access
  useEffect(() => {
    window.openSettings = openSettings;
  }, [openSettings]);
  // Detect PWA mode
  useEffect(() => {
    // Check if running in standalone mode (PWA)
    const checkPWA = () => {
      const isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
                          window.navigator.standalone ||
                          document.referrer.includes('android-app://');
      setIsPWA(isStandalone);
      document.addEventListener('touchstart', {});

      // Add class to html and body for CSS targeting
      if (isStandalone) {
        document.documentElement.classList.add('pwa-mode');
        document.body.classList.add('pwa-mode');
      } else {
        document.documentElement.classList.remove('pwa-mode');
        document.body.classList.remove('pwa-mode');
      }
    };

    checkPWA();

    // Listen for changes
    window.matchMedia('(display-mode: standalone)').addEventListener('change', checkPWA);

    return () => {
      window.matchMedia('(display-mode: standalone)').removeEventListener('change', checkPWA);
    };
  }, []);

  // Detect mobile
  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };

    checkMobile();
    window.addEventListener('resize', checkMobile);

    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Handle URL parameters for project/session selection
  useEffect(() => {
    const projectParam = searchParams.get('project');
    const sessionParam = searchParams.get('session');

    if (projectParam && projects.length > 0) {
      // Find the project by path
      const project = projects.find(p => p.name === projectParam || p.fullPath === projectParam);

      if (project) {
        setSelectedProject(project);

        if (sessionParam) {
          // Search in all session types
          const allSessions = [
            ...(project.sessions || []),
            ...(project.cursorSessions || []),
            ...(project.codexSessions || [])
          ];

          // Find the session
          let session = allSessions.find(s => s.id === sessionParam);

          if (session) {
            setSelectedSession(session);
          } else {
            // Session not in loaded list - create minimal session object
            // The ChatInterface will load the full session when rendered
            setSelectedSession({
              id: sessionParam,
              title: 'Loading...',
              __fromSearch: true  // Mark as coming from search
            });
          }
        }
      }
    }
  }, [searchParams, projects]);

  // Fetch global session statuses for title display
  useEffect(() => {
    const fetchSessionStatuses = async () => {
      try {
        const response = await api.activeSessions();
        if (response.ok) {
          const data = await response.json();
          // Convert array to map by sessionId
          const statusMap = {};
          data.sessions.forEach(session => {
            if (session.sessionId) {
              statusMap[session.sessionId] = {
                status: session.status,
                projectPath: session.projectPath,
                lastActivity: session.lastActivity,
                lastUserInput: session.lastUserInput || null
              };
            }
          });
          // Only update state if the data has actually changed
          setSessionStatuses(prev => {
            // Quick check: if session count differs, definitely changed
            const prevKeys = Object.keys(prev);
            const newKeys = Object.keys(statusMap);
            if (prevKeys.length !== newKeys.length) {
              return statusMap;
            }
            // Check if any session status actually changed
            for (const key of newKeys) {
              const prevSession = prev[key];
              const newSession = statusMap[key];
              if (!prevSession ||
                  prevSession.status !== newSession.status ||
                  prevSession.lastUserInput !== newSession.lastUserInput) {
                return statusMap;
              }
            }
            // No changes, return previous reference to prevent re-render
            return prev;
          });
        }
      } catch (error) {
        console.error('[App] Failed to fetch session statuses:', error);
      }
    };

    // Fetch immediately
    fetchSessionStatuses();

    // Set up polling interval
    const interval = setInterval(fetchSessionStatuses, 2000);

    return () => clearInterval(interval);
  }, []);

  // Handle URL-based session loading
  useEffect(() => {
    if (sessionId && projects.length > 0) {
      // Skip if this session is already selected - prevents infinite re-renders
      if (selectedSession?.id === sessionId) {
        return;
      }

      // Find the session across all projects
      for (const project of projects) {
        let session = project.sessions?.find(s => s.id === sessionId);
        if (session) {
          setSelectedProject(project);
          setSelectedSession({ ...session, __provider: 'claude' });
          setActiveTab('chat');
          return;
        }
        // Also check Cursor sessions
        const cSession = project.cursorSessions?.find(s => s.id === sessionId);
        if (cSession) {
          setSelectedProject(project);
          setSelectedSession({ ...cSession, __provider: 'cursor' });
          setActiveTab('chat');
          return;
        }
      }

      // If session not found, it might be a newly created session
      // Just navigate to it and it will be found when the sidebar refreshes
      // Don't redirect to home, let the session load naturally
    }
  }, [sessionId, projects, selectedSession, setSelectedProject, setSelectedSession]);

  // Update selected session when projects change
  useEffect(() => {
    updateSelectedSessionFromProject(projects, selectedProject);
  }, [projects, selectedProject, updateSelectedSessionFromProject]);

  // Add/remove mouse event listeners for resize
  useEffect(() => {
    if (isResizing) {
      window.addEventListener('mousemove', handleResizeMove);
      window.addEventListener('mouseup', handleResizeEnd);
      return () => {
        window.removeEventListener('mousemove', handleResizeMove);
        window.removeEventListener('mouseup', handleResizeEnd);
      };
    }
  }, [isResizing, handleResizeMove, handleResizeEnd]);

  // Global keyboard handler for search
  useEffect(() => {
    const handleKeyDown = (e) => {
      // Check for Cmd+K on Mac or Ctrl+K on Windows/Linux
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setShowGlobalSearch(prev => !prev);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [setShowGlobalSearch]);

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
                  onNewSession={handleNewSession}
                  onSessionDelete={handleSessionDeleteWrapper}
                  onProjectDelete={handleProjectDelete}
                  isLoading={isLoadingProjects}
                  loadingProgress={loadingProgress || wsLoadingProgress}
                  onRefresh={handleSidebarRefresh}
                  onShowSettings={() => setShowSettings(true)}
                  updateAvailable={updateAvailable}
                  latestVersion={latestVersion}
                  currentVersion={currentVersion}
                  releaseInfo={releaseInfo}
                  onShowVersionModal={() => setShowVersionModal(true)}
                  isPWA={isPWA}
                  isMobile={isMobile}
                  onToggleSidebar={() => setSidebarVisible(false)}
                />
              ) : (
                /* Collapsed Sidebar */
                <div className="h-full flex flex-col items-center py-4 gap-4">
                  {/* Expand Button */}
                  <button
                    onClick={() => setSidebarVisible(true)}
                    className="p-2 hover:bg-accent rounded-md transition-colors duration-200 group"
                    aria-label={t('versionUpdate.ariaLabels.showSidebar')}
                    title={t('versionUpdate.ariaLabels.showSidebar')}
                  >
                    <svg
                      className="w-5 h-5 text-foreground group-hover:scale-110 transition-transform"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 5l7 7-7 7M5 5l7 7-7 7" />
                    </svg>
                  </button>

                  {/* Settings Icon */}
                  <button
                    onClick={() => setShowSettings(true)}
                    className="p-2 hover:bg-accent rounded-md transition-colors duration-200"
                    aria-label={t('versionUpdate.ariaLabels.settings')}
                    title={t('versionUpdate.ariaLabels.settings')}
                  >
                    <SettingsIcon className="w-5 h-5 text-muted-foreground hover:text-foreground transition-colors" />
                  </button>

                  {/* Update Indicator */}
                  {updateAvailable && (
                    <button
                      onClick={() => setShowVersionModal(true)}
                      className="relative p-2 hover:bg-accent rounded-md transition-colors duration-200"
                      aria-label={t('versionUpdate.ariaLabels.updateAvailable')}
                      title={t('versionUpdate.ariaLabels.updateAvailable')}
                    >
                      <Sparkles className="w-5 h-5 text-blue-500" />
                      <span className="absolute top-1 right-1 w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
                    </button>
                )}
              </div>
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
        <div className={`fixed inset-0 z-50 flex transition-all duration-150 ease-out ${
          sidebarOpen ? 'opacity-100 visible' : 'opacity-0 invisible'
        }`}>
          <button
            className="fixed inset-0 bg-background/80 backdrop-blur-sm transition-opacity duration-150 ease-out"
            onClick={(e) => {
              e.stopPropagation();
              setSidebarOpen(false);
            }}
            onTouchStart={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSidebarOpen(false);
            }}
            aria-label={t('versionUpdate.ariaLabels.closeSidebar')}
          />
          <div
            className={`relative w-[85vw] max-w-sm sm:w-80 h-full bg-card border-r border-border transform transition-transform duration-150 ease-out ${
              sidebarOpen ? 'translate-x-0' : '-translate-x-full'
            }`}
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
          >
            <Sidebar
              projects={projects}
              selectedProject={selectedProject}
              selectedSession={selectedSession}
              onProjectSelect={handleProjectSelect}
              onSessionSelect={handleSessionSelect}
              onNewSession={handleNewSession}
              onSessionDelete={handleSessionDeleteWrapper}
              onProjectDelete={handleProjectDelete}
              isLoading={isLoadingProjects}
              loadingProgress={loadingProgress || wsLoadingProgress}
              onRefresh={handleSidebarRefresh}
              onShowSettings={() => setShowSettings(true)}
              updateAvailable={updateAvailable}
              latestVersion={latestVersion}
              currentVersion={currentVersion}
              releaseInfo={releaseInfo}
              onShowVersionModal={() => setShowVersionModal(true)}
              isPWA={isPWA}
              isMobile={isMobile}
              onToggleSidebar={() => setSidebarVisible(false)}
            />
          </div>
        </div>
      )}

      {/* Main Content Area - Flexible */}
      <div className={`flex-1 flex flex-col min-w-0 ${isMobile && !isInputFocused ? 'pb-mobile-nav' : ''}`}>
        <MainContent
          projects={projects}
          selectedProject={selectedProject}
          selectedSession={selectedSession}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          ws={ws}
          sendMessage={sendMessage}
          messages={messages}
          isMobile={isMobile}
          isPWA={isPWA}
          onMenuClick={() => setSidebarOpen(true)}
          isLoading={isLoadingProjects}
          onInputFocusChange={setIsInputFocused}
          onSessionActive={markSessionAsActive}
          onSessionInactive={markSessionAsInactive}
          onSessionProcessing={markSessionAsProcessing}
          onSessionNotProcessing={markSessionAsNotProcessing}
          processingSessions={processingSessions}
          onReplaceTemporarySession={replaceTemporarySession}
          onNavigateToSession={(sessionId) => navigate(`/session/${sessionId}`)}
          onShowSettings={() => setShowSettings(true)}
          autoExpandTools={autoExpandTools}
          showRawParameters={showRawParameters}
          showThinking={showThinking}
          autoScrollToBottom={autoScrollToBottom}
          sendByCtrlEnter={sendByCtrlEnter}
          externalMessageUpdate={externalMessageUpdate}
          isSplitEnabled={isSplitEnabled}
          onSplitChange={setIsSplitEnabled}
          externalProjectSelect={externalProjectSelect}
          externalSessionSelect={externalSessionSelect}
          onExternalSelectHandled={clearExternalSelection}
        />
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
          onToggle={setShowQuickSettings}
          autoExpandTools={autoExpandTools}
          onAutoExpandChange={setAutoExpandTools}
          showRawParameters={showRawParameters}
          onShowRawParametersChange={setShowRawParameters}
          showThinking={showThinking}
          onShowThinkingChange={setShowThinking}
          autoScrollToBottom={autoScrollToBottom}
          onAutoScrollChange={setAutoScrollToBottom}
          sendByCtrlEnter={sendByCtrlEnter}
          onSendByCtrlEnterChange={setSendByCtrlEnter}
          enableNotifications={enableNotifications}
          onEnableNotificationsChange={setEnableNotifications}
          notificationPermission={notificationPermission}
          onRequestNotificationPermission={requestPermission}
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
      <GlobalSearch
        isOpen={showGlobalSearch}
        onClose={() => setShowGlobalSearch(false)}
      />
    </div>
  );
}

// Root App component with router
function App() {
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
                        v7_relativeSplatPath: true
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
