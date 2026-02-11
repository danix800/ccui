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
import { useTranslation } from 'react-i18next';
import ChatInterface from '../features/chat/components/ChatInterface';
import ErrorBoundary from './ErrorBoundary';
import SessionPanel from './split-view/SessionPanel';
import SplitViewToolbar from './split-view/SplitViewToolbar';
import SplitViewSidebar from './split-view/SplitViewSidebar';
import { useSplitViewState } from '../hooks/useSplitViewState';
import { useProjectSessionSync } from '../hooks/useProjects';
import { usePanelManagement } from '../hooks/usePanelManagement';
import type { Message, Project, Session, Task } from '../types/components';

interface SplitSessionViewProps {
  // All available projects
  projects: Project[];
  selectedProject: Project | null;
  selectedSession: Session | null;

  // WebSocket and messaging
  ws: WebSocket | null;
  sendMessage: (message: any) => void;
  messages: Message[];

  // File handling
  onFileOpen: (filePath: string, diffInfo?: any, imageList?: any) => void;

  // Input focus
  onInputFocusChange: (focused: boolean) => void;

  // Session Protection Props - properly typed
  onSessionActive: (sessionId: string) => void;
  onSessionInactive: (sessionId: string) => void;
  onSessionProcessing: (sessionId: string) => void;
  onSessionNotProcessing: (sessionId: string) => void;
  processingSessions: Set<string>;
  onReplaceTemporarySession: (tempId: string, realId: string) => void;

  // Navigation and settings
  onNavigateToSession: (sessionId: string) => void;
  onShowSettings: () => void;
  onShowAllTasks?: () => void;

  // Chat settings
  autoExpandTools: boolean;
  showRawParameters: boolean;
  showThinking: boolean;
  autoScrollToBottom: boolean;
  sendByCtrlEnter: boolean;

  // External updates
  externalMessageUpdate: any;

  // Split view specific props
  isSplitEnabled: boolean;
  onSplitChange: (enabled: boolean) => void;

  // External selection update props (from sidebar)
  externalProjectSelect: Project | null; // Project selected from sidebar
  externalSessionSelect: Session | null; // Session selected from sidebar
  onExternalSelectHandled: () => void; // Callback to clear the external selection after handling
}

// Minimum panel width in pixels
const MIN_PANEL_WIDTH = 400;
// Maximum number of panels allowed
const MAX_PANELS = 6;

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
  showThinking,
  autoScrollToBottom,
  sendByCtrlEnter,
  externalMessageUpdate,
  onShowAllTasks,
  // Split view specific props
  isSplitEnabled = false,
  onSplitChange,
  // External selection update props (from sidebar)
  externalProjectSelect, // Project selected from sidebar
  externalSessionSelect, // Session selected from sidebar
  onExternalSelectHandled, // Callback to clear the external selection after handling
}) => {
  const { t } = useTranslation();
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
    setPanels as any,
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
    handleRemovePanel,
  } = usePanelManagement(
    gridRows,
    gridColumns,
    setGridRows,
    setGridColumns,
    setPanels as any,
    setFocusedPanelId,
    onSplitChange
  );

  // Total panel count
  const totalPanels = gridRows * gridColumns;

  // If split is not enabled, render normal ChatInterface
  if (!isSplitEnabled) {
    return (
      <div className="h-full flex flex-col">
        <div className="flex-1 min-h-0">
          <ErrorBoundary showDetails={true}>
            <ChatInterface
              selectedProject={selectedProject as any}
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
              onNavigateToSession={onNavigateToSession as any}
              onShowSettings={onShowSettings}
              autoExpandTools={autoExpandTools}
              showRawParameters={showRawParameters}
              showThinking={showThinking}
              autoScrollToBottom={autoScrollToBottom}
              sendByCtrlEnter={sendByCtrlEnter}
              externalMessageUpdate={externalMessageUpdate}
              onShowAllTasks={onShowAllTasks}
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
                onProjectSelect={handleProjectSelect as any}
                onSessionSelect={handleSessionSelect}
                onNewSession={handleNewSession}
                onSessionActive={onSessionActive}
                onSessionInactive={onSessionInactive}
                onSessionProcessing={onSessionProcessing}
                onSessionNotProcessing={onSessionNotProcessing}
                processingSessions={processingSessions}
                onReplaceTemporarySession={onReplaceTemporarySession}
                onNavigateToSession={onNavigateToSession as any}
                onFileOpen={onFileOpen}
                onShowSettings={onShowSettings}
                autoExpandTools={autoExpandTools}
                showRawParameters={showRawParameters}
                showThinking={showThinking}
                autoScrollToBottom={autoScrollToBottom}
                sendByCtrlEnter={sendByCtrlEnter}
                externalMessageUpdate={externalMessageUpdate}
                isFocused={focusedPanelId === panel.id}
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
