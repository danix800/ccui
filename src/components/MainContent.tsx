/*
 * MainContent.tsx - Main Content Area with SessionListItem Protection Props Passthrough
 *
 * SESSION PROTECTION PASSTHROUGH:
 * ===============================
 *
 * This component serves as a passthrough layer for SessionListItem Protection functions:
 * - Receives session management functions from App.tsx
 * - Passes them down to ChatInterface.tsx
 *
 * No session protection logic is implemented here - it's purely a props bridge.
 */

import React, { useCallback, useEffect, useState } from 'react';

import ContentPanels from '@/components/ContentPanels';
import EmptyProjectScreen from '@/components/EmptyProjectScreen';
import InboxHeaderEntry from '@/components/inbox/InboxHeaderEntry';
import LoadingScreen from '@/components/LoadingScreen';
import ModalsAndOverlays from '@/components/ModalsAndOverlays';
import TabNavigation from '@/components/TabNavigation';
import { useTaskState } from '@/features/taskmaster/hooks/useTaskOperations';
import { useEditorState } from '@/hooks/useEditorState';
import { useTerminalState } from '@/hooks/useTerminalState';

import type { BookmarkState } from '@/hooks/useBookmarks';
import type { DiffInfo } from '@/hooks/useCodeEditor';
import type { UnifiedImage } from '@/hooks/useImageOperations';
import type { InboundWsEventWithMeta } from '@/utils/websocket';
import type { WsCommand, ProjectViewModel, SessionListItem } from '@shared/models';

interface MainContentProps {
  projects: ProjectViewModel[]; // All available projects for split view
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
  // SessionListItem Protection Props: Functions passed down from App.tsx to manage active session state
  // These functions control when project updates are paused during active conversations
  onSessionActive: (
    sessionId: string,
    context?: { projectName?: string; session?: SessionListItem }
  ) => void; // Mark session as active when user sends message
  onSessionInactive: (sessionId: string) => void; // Mark session as inactive when conversation completes/aborts
  onSessionProcessing: (sessionId: string) => void; // Mark session as processing (thinking/working)
  onSessionNotProcessing: (sessionId: string) => void; // Mark session as not processing (finished thinking)
  processingSessions: Set<string>; // Set of session IDs currently processing
  // The actual function from useSessions takes just the real session ID
  onReplaceTemporarySession: (realSessionId: string) => void; // Replace temporary session ID with real session ID from WebSocket
  onNavigateToSession: (projectId: string, sessionId: string) => void; // Navigate to a specific session (for Claude CLI session duplication workaround)
  onShowSettings: () => void; // Show tools settings panel
  autoExpandTools: boolean; // Auto-expand tool accordions
  showRawParameters: boolean; // Show raw parameters in tool accordions
  showBashOutput: boolean; // Show Bash tool execution output
  showThinking: boolean; // Show thinking/reasoning sections
  autoScrollToBottom: boolean; // Auto-scroll to bottom when new messages arrive
  sendByCtrlEnter: boolean; // Send by Ctrl+Enter mode for East Asian language input
  inputAutoHide?: boolean; // Auto-hide input area (macOS Dock style)
  externalMessageUpdate: number; // Trigger for external CLI updates to current session
  // Split View props
  isSplitEnabled: boolean; // Enable split view mode for multiple panels
  onSplitChange: (enabled: boolean) => void; // Callback when split view is toggled
  // External selection props for split view - routes sidebar clicks to focused panel
  externalProjectSelect: ProjectViewModel | null; // ProjectViewModel selected from sidebar (for split view)
  externalSessionSelect: SessionListItem | null; // SessionListItem selected from sidebar (for split view)
  onExternalSelectHandled: () => void; // Clear the external selection after handling
}

const MainContent: React.FC<MainContentProps> = ({
  projects, // All available projects for split view
  selectedProject,
  selectedSession,
  activeTab,
  setActiveTab,
  ws,
  sendMessage,
  messages,
  isMobile,
  isPWA: _isPWA,
  onMenuClick,
  isLoading,
  onInputFocusChange,
  // SessionListItem Protection Props: Functions passed down from App.jsx to manage active session state
  // These functions control when project updates are paused during active conversations
  onSessionActive, // Mark session as active when user sends message
  onSessionInactive, // Mark session as inactive when conversation completes/aborts
  onSessionProcessing, // Mark session as processing (thinking/working)
  onSessionNotProcessing, // Mark session as not processing (finished thinking)
  processingSessions, // Set of session IDs currently processing
  onReplaceTemporarySession, // Replace temporary session ID with real session ID from WebSocket
  onNavigateToSession, // Navigate to a specific session (for Claude CLI session duplication workaround)
  onShowSettings, // Show tools settings panel
  autoExpandTools, // Auto-expand tool accordions
  showRawParameters, // Show raw parameters in tool accordions
  showBashOutput, // Show Bash tool execution output
  showThinking, // Show thinking/reasoning sections
  autoScrollToBottom, // Auto-scroll to bottom when new messages arrive
  sendByCtrlEnter, // Send by Ctrl+Enter mode for East Asian language input
  inputAutoHide, // Auto-hide input area
  externalMessageUpdate, // Trigger for external CLI updates to current session
  // Split View props
  isSplitEnabled, // Enable split view mode for multiple panels
  onSplitChange, // Callback when split view is toggled
  // External selection props for split view - routes sidebar clicks to focused panel
  externalProjectSelect, // ProjectViewModel selected from sidebar (for split view)
  externalSessionSelect, // SessionListItem selected from sidebar (for split view)
  onExternalSelectHandled, // Clear the external selection after handling
}) => {
  // Removed unused t from useTranslation

  // Custom hooks for state management
  const editorState = useEditorState();
  const taskState = useTaskState();
  const terminalState = useTerminalState();
  const [bookmarkState, setBookmarkState] = useState<BookmarkState | null>(null);

  // Listen for terminal toggle events from FAB in ChatInterface
  const handleTerminalToggle = useCallback(() => {
    terminalState.setShowFloatingTerminal(!terminalState.showFloatingTerminal);
  }, [terminalState]);

  useEffect(() => {
    window.addEventListener('toggle-floating-terminal', handleTerminalToggle);
    return () => window.removeEventListener('toggle-floating-terminal', handleTerminalToggle);
  }, [handleTerminalToggle]);

  // Broadcast terminal state changes so ChatInterface FAB stays in sync
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('floating-terminal-state', {
        detail: { visible: terminalState.showFloatingTerminal },
      })
    );
  }, [terminalState.showFloatingTerminal]);
  const taskCurrentProject = taskState.currentProject;
  const setTaskCurrentProject = taskState.setCurrentProject;

  // Sync selectedProject with TaskMaster context
  useEffect(() => {
    if (selectedProject && selectedProject !== taskCurrentProject) {
      setTaskCurrentProject?.(selectedProject as never);
    }
  }, [selectedProject, taskCurrentProject, setTaskCurrentProject]);

  // Switch away from tasks tab when tasks are disabled or TaskMaster is not installed
  useEffect(() => {
    if (!taskState.shouldShowTasksTab && activeTab === 'tasks') {
      setActiveTab('chat');
    }
  }, [taskState.shouldShowTasksTab, activeTab, setActiveTab]);

  // Wrapper function for file open to pass selectedProject
  const handleFileOpen = (
    filePath: string,
    diffInfo: DiffInfo | null = null,
    imageList: UnifiedImage[] | null = null,
    currentImage?: UnifiedImage | null
  ) => {
    editorState.handleFileOpen(filePath, diffInfo, imageList, selectedProject, currentImage);
  };

  // Wrapper function for image navigate to pass selectedProject
  const handleImageNavigate = (direction: 'prev' | 'next') => {
    editorState.handleImageNavigate(direction, selectedProject);
  };

  // Wrapper function for mouse down to pass isMobile
  const handleMouseDown = (e: React.MouseEvent) => {
    editorState.handleMouseDown(e, isMobile);
  };

  if (isLoading) {
    return <LoadingScreen isMobile={isMobile} onMenuClick={onMenuClick} />;
  }

  if (!selectedProject) {
    return <EmptyProjectScreen isMobile={isMobile} onMenuClick={onMenuClick} />;
  }

  return (
    <div className="h-full flex flex-col relative">
      {/* Header with tabs - hide entirely in split mode for chat tab */}
      {!(isSplitEnabled && activeTab === 'chat' && !isMobile) && (
        <div className="bg-background border-b border-border p-2 sm:p-2 pwa-header-safe flex-shrink-0">
          <TabNavigation
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            selectedSession={selectedSession}
            selectedProject={selectedProject}
            shouldShowTasksTab={taskState.shouldShowTasksTab}
            isMobile={isMobile}
            onMenuClick={onMenuClick}
            bookmarkState={bookmarkState}
            inboxSlot={<InboxHeaderEntry />}
          />
        </div>
      )}

      {/* Content Area with Right Sidebar */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div
          className={`flex-1 flex flex-col min-h-0 overflow-hidden ${editorState.editingFile ? 'mr-0' : ''} ${editorState.editorExpanded ? 'hidden' : ''}`}
        >
          <ContentPanels
            activeTab={activeTab}
            shouldShowTasksTab={taskState.shouldShowTasksTab}
            projects={projects}
            selectedProject={selectedProject}
            selectedSession={selectedSession}
            ws={ws}
            sendMessage={sendMessage}
            messages={messages}
            handleFileOpen={handleFileOpen}
            onInputFocusChange={onInputFocusChange}
            onSessionActive={onSessionActive}
            onSessionInactive={onSessionInactive}
            onSessionProcessing={onSessionProcessing}
            onSessionNotProcessing={onSessionNotProcessing}
            processingSessions={processingSessions}
            onReplaceTemporarySession={onReplaceTemporarySession}
            onNavigateToSession={onNavigateToSession}
            onShowSettings={onShowSettings}
            autoExpandTools={autoExpandTools}
            showRawParameters={showRawParameters}
            showBashOutput={showBashOutput}
            showThinking={showThinking}
            autoScrollToBottom={autoScrollToBottom}
            sendByCtrlEnter={sendByCtrlEnter}
            inputAutoHide={inputAutoHide}
            externalMessageUpdate={externalMessageUpdate}
            isSplitEnabled={isSplitEnabled}
            onSplitChange={onSplitChange}
            externalProjectSelect={externalProjectSelect}
            externalSessionSelect={externalSessionSelect}
            onExternalSelectHandled={onExternalSelectHandled}
            isMobile={isMobile}
            tasksEnabled={taskState.tasksEnabled}
            setActiveTab={setActiveTab}
            tasks={taskState.tasks}
            handleTaskClick={taskState.handleTaskClick}
            currentProject={taskState.currentProject}
            refreshTasks={taskState.refreshTasks}
            handleShowPRDEditor={taskState.handleShowPRDEditor}
            existingPRDs={taskState.existingPRDs}
            handleRefreshPRDs={taskState.handleRefreshPRDs}
            onBookmarkStateChange={setBookmarkState}
          />
        </div>

        <ModalsAndOverlays
          // Editor state
          editingFile={editorState.editingFile}
          editingImage={editorState.editingImage}
          allImages={editorState.allImages}
          editorWidth={String(editorState.editorWidth)}
          editorExpanded={editorState.editorExpanded}
          resizeRef={editorState.resizeRef}
          handleCloseEditor={editorState.handleCloseEditor}
          handleToggleEditorExpand={editorState.handleToggleEditorExpand}
          handleMouseDown={handleMouseDown}
          handleImageNavigate={handleImageNavigate}
          // Task state
          shouldShowTasksTab={taskState.shouldShowTasksTab}
          showTaskDetail={taskState.showTaskDetail}
          selectedTask={taskState.selectedTask}
          handleTaskDetailClose={taskState.handleTaskDetailClose}
          handleTaskStatusChange={taskState.handleTaskStatusChange}
          handleTaskClick={taskState.handleTaskClick}
          showPRDEditor={taskState.showPRDEditor}
          currentProject={taskState.currentProject}
          selectedPRD={taskState.selectedPRD}
          handleClosePRDEditor={taskState.handleClosePRDEditor}
          handlePRDSave={taskState.handlePRDSave}
          prdNotification={taskState.prdNotification}
          // Terminal state
          showFloatingTerminal={terminalState.showFloatingTerminal}
          setShowFloatingTerminal={terminalState.setShowFloatingTerminal}
          floatingTerminalMode={terminalState.floatingTerminalMode}
          // Other props
          selectedProject={selectedProject}
          selectedSession={selectedSession}
          isMobile={isMobile}
        />
      </div>
    </div>
  );
};

export default React.memo(MainContent);
