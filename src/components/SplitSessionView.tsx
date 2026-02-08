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
import type { Message, Project, Session, Task } from '../types/domain';

interface SplitSessionViewProps {
  // All available projects
  selectedProject?: any;
  // External selection update props (from sidebar)
  externalProjectSelect?: string;
  // Primary session (used for first panel by default)
  ws?: any[];
  // Project selected from sidebar
  externalSessionSelect?: string;
  // Session selected from sidebar
  onExternalSelectHandled  // Callback to clear the external selection after handling?: string;
  // Split view specific props
  isSplitEnabled?: any;
  autoExpandTools?: any[];
  autoScrollToBottom?: any;
  externalMessageUpdate?: any;
  messages?: Message[];
  onFileOpen?: () => void;
  onInputFocusChange?: () => void;
  onNavigateToSession?: () => void;
  onReplaceTemporarySession?: () => void;
  onSessionActive?: () => void;
  onSessionInactive?: () => void;
  onSessionNotProcessing?: () => void;
  onSessionProcessing?: () => void;
  onShowAllTasks?: () => void;
  onShowSettings?: () => void;
  onSplitChange?: () => void;
  processingSessions?: any[];
  projects?: Project[];
  selectedSession?: any;
  sendByCtrlEnter?: any;
  sendMessage?: any;
  showRawParameters?: boolean;
  showThinking?: boolean;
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
  externalProjectSelect,   // Project selected from sidebar
  externalSessionSelect,   // Session selected from sidebar
  onExternalSelectHandled  // Callback to clear the external selection after handling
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
    setFocusedPanelId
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
    handleRemovePanel
  } = usePanelManagement(
    gridRows,
    gridColumns,
    setGridRows,
    setGridColumns,
    setPanels,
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
                onProjectSelect={handleProjectSelect}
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
}

export default memo(SplitSessionView);
