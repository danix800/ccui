/*
 * SplitSessionView.jsx - Multi-Panel Session Container
 *
 * Allows viewing multiple chat sessions side-by-side on large screens.
 * Features:
 * - Dynamic panel creation/removal
 * - Adjustable panel widths with drag handles
 * - Independent project AND session selection per panel
 * - Responsive: collapses to single view on smaller screens
 */

import React, { useRef, memo } from 'react';

import ErrorBoundary from '@/components/ErrorBoundary';
import SessionPanel from '@/components/split-view/SessionPanel';
import SplitViewSidebar from '@/components/split-view/SplitViewSidebar';
import SplitViewToolbar from '@/components/split-view/SplitViewToolbar';
import ChatInterface from '@/features/chat/components/ChatInterface';
import { usePanelManagement } from '@/hooks/usePanelManagement';
import { useProjectSessionSync } from '@/hooks/useProjects';
import { useSplitViewState } from '@/hooks/useSplitViewState';

import type { BookmarkState } from '@/hooks/useBookmarks';
import type { DiffInfo } from '@/hooks/useCodeEditor';
import type { UnifiedImage } from '@/hooks/useImageOperations';
import type { InboundWsEventWithMeta } from '@/utils/websocket';
import type { WsCommand, ProjectViewModel, SessionListItem } from '@shared/models';

interface SplitSessionViewProps {
  // All available projects
  projects: ProjectViewModel[];
  selectedProject: ProjectViewModel | null;
  selectedSession: SessionListItem | null;

  // WebSocket and messaging
  ws: WebSocket | null;
  sendMessage: (message: WsCommand) => void;
  messages: InboundWsEventWithMeta[];

  // File handling
  onFileOpen: (
    filePath: string,
    diffInfo?: DiffInfo | null,
    imageList?: UnifiedImage[],
    currentImage?: UnifiedImage | null
  ) => void;

  // Input focus
  onInputFocusChange: (focused: boolean) => void;

  // Session Protection Props - properly typed
  onSessionActive: (
    sessionId: string,
    context?: { projectName?: string; session?: SessionListItem }
  ) => void;
  onSessionInactive: (sessionId: string) => void;
  onSessionProcessing: (sessionId: string) => void;
  onSessionNotProcessing: (sessionId: string) => void;
  processingSessions: Set<string>;
  onReplaceTemporarySession: (tempId: string, realId: string) => void;

  // Navigation and settings
  onNavigateToSession: (projectId: string, sessionId: string) => void;
  onShowSettings: () => void;
  onShowAllTasks?: () => void;

  // Chat settings
  autoExpandTools: boolean;
  showRawParameters: boolean;
  showBashOutput: boolean;
  showThinking: boolean;
  autoScrollToBottom: boolean;
  sendByCtrlEnter: boolean;
  inputAutoHide?: boolean;

  // External updates
  externalMessageUpdate: number;

  // Split view specific props
  isSplitEnabled: boolean;
  onSplitChange: (enabled: boolean) => void;

  // External selection update props (from sidebar)
  externalProjectSelect: ProjectViewModel | null; // Project selected from sidebar
  externalSessionSelect: SessionListItem | null; // Session selected from sidebar
  onExternalSelectHandled: () => void; // Callback to clear the external selection after handling

  // Bookmark state notification
  onBookmarkStateChange?: (state: BookmarkState | null) => void;
}

// Minimum panel width in pixels (reserved for future use)
const _MIN_PANEL_WIDTH = 400;
// Maximum number of panels allowed (reserved for future use)
const _MAX_PANELS = 6;

/**
 * SplitSessionView - Main container for multi-panel view
 */
const SplitSessionView: React.FC<SplitSessionViewProps> = ({
  projects, // All available projects
  selectedProject,
  selectedSession, // Primary session (used for first panel by default)
  ws,
  sendMessage,
  messages,
  onFileOpen,
  onInputFocusChange,
  onSessionActive,
  onSessionInactive,
  onSessionProcessing,
  onSessionNotProcessing,
  processingSessions,
  onReplaceTemporarySession,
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
  onShowAllTasks,
  // Split view specific props
  isSplitEnabled = false,
  onSplitChange,
  // External selection update props (from sidebar)
  externalProjectSelect, // Project selected from sidebar
  externalSessionSelect, // Session selected from sidebar
  onExternalSelectHandled, // Callback to clear the external selection after handling
  onBookmarkStateChange,
}) => {
  // Removed unused t from useTranslation
  const containerRef = useRef<HTMLDivElement>(null);

  // Use custom hooks for state management
  const {
    gridRows,
    gridColumns,
    panels,
    focusedPanelId,
    setGridRows,
    setGridColumns,
    setPanels,
    setFocusedPanelId,
  } = useSplitViewState(selectedProject, selectedSession, projects, isSplitEnabled);

  // Handle external project/session selections from sidebar
  useProjectSessionSync(
    isSplitEnabled,
    externalProjectSelect,
    externalSessionSelect,
    focusedPanelId,
    panels,
    setPanels,
    projects,
    onExternalSelectHandled
  );

  // Use custom hook for panel management
  const {
    handlePanelFocus,
    handleProjectSelect,
    handleSessionSelect,
    handleNewSession,
    handleAddColumn,
    handleRemoveColumn,
    handleAddRow,
    handleRemoveRow,
  } = usePanelManagement(
    gridRows,
    gridColumns,
    setGridRows,
    setGridColumns,
    setPanels,
    setFocusedPanelId,
    onSplitChange
  );

  const handlePanelProjectSelect = (panelId: string, project: ProjectViewModel): void => {
    handleProjectSelect(panelId, project);
  };

  // If split is not enabled, render normal ChatInterface
  if (!isSplitEnabled) {
    return (
      <div className="h-full flex flex-col">
        <div className="flex-1 min-h-0">
          <ErrorBoundary showDetails={true}>
            <ChatInterface
              selectedProject={selectedProject}
              selectedSession={selectedSession}
              ws={ws}
              sendMessage={sendMessage}
              messages={messages}
              onFileOpen={onFileOpen}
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
              onShowAllTasks={onShowAllTasks}
              isSplitEnabled={isSplitEnabled}
              onSplitChange={onSplitChange}
              onBookmarkStateChange={onBookmarkStateChange}
            />
          </ErrorBoundary>
        </div>
      </div>
    );
  }

  // Multi-panel view with CSS Grid and row/column controls
  return (
    <div className="h-full flex flex-col">
      <SplitViewToolbar
        gridRows={gridRows}
        gridColumns={gridColumns}
        onAddColumn={handleAddColumn}
        onRemoveColumn={handleRemoveColumn}
        onAddRow={handleAddRow}
        onRemoveRow={handleRemoveRow}
        onExitSplitView={() => onSplitChange?.(false)}
      />

      {/* Main content area with right sidebar for row controls */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Panels Container - CSS Grid */}
        <div
          ref={containerRef}
          className="flex-1 min-h-0 overflow-hidden"
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${gridColumns}, 1fr)`,
            gridTemplateRows: `repeat(${gridRows}, 1fr)`,
            gap: '1px',
            backgroundColor: 'rgb(229 231 235)', // gray-200 for gap color
          }}
        >
          {panels.flat().map((panel, index) => (
            <div
              key={panel.id}
              onClick={() => handlePanelFocus(panel.id)}
              className={`bg-white dark:bg-gray-900 min-h-0 overflow-hidden transition-all duration-150 border-2 ${
                focusedPanelId === panel.id
                  ? 'border-blue-500 dark:border-blue-400'
                  : 'border-transparent'
              }`}
            >
              <SessionPanel
                panel={panel}
                panelIndex={index}
                projects={projects}
                ws={ws}
                sendMessage={sendMessage}
                messages={messages}
                onProjectSelect={handlePanelProjectSelect}
                onSessionSelect={handleSessionSelect}
                onNewSession={handleNewSession}
                onSessionActive={onSessionActive}
                onSessionInactive={onSessionInactive}
                onSessionProcessing={onSessionProcessing}
                onSessionNotProcessing={onSessionNotProcessing}
                processingSessions={processingSessions}
                onReplaceTemporarySession={onReplaceTemporarySession}
                onNavigateToSession={onNavigateToSession}
                onFileOpen={onFileOpen}
                onShowSettings={onShowSettings}
                autoExpandTools={autoExpandTools}
                showRawParameters={showRawParameters}
                showBashOutput={showBashOutput}
                showThinking={showThinking}
                autoScrollToBottom={autoScrollToBottom}
                sendByCtrlEnter={sendByCtrlEnter}
                inputAutoHide={inputAutoHide}
                externalMessageUpdate={externalMessageUpdate}
                isFocused={focusedPanelId === panel.id}
                isSplitEnabled={isSplitEnabled}
                onSplitChange={onSplitChange}
              />
            </div>
          ))}
        </div>

        <SplitViewSidebar
          gridRows={gridRows}
          onAddRow={handleAddRow}
          onRemoveRow={handleRemoveRow}
        />
      </div>
    </div>
  );
};

export default memo(SplitSessionView);
