/**
 * ContentPanels.jsx - Content panels component for different tabs
 */

import React from 'react';

import ArchivesView from '@/components/archives/ArchivesView';
import ErrorBoundary from '@/components/ErrorBoundary';
import FileTree from '@/components/FileTree';
import SplitSessionView from '@/components/SplitSessionView';
import StandaloneShell from '@/components/StandaloneShell';
import GitPanel from '@/features/git/components/GitPanel';
import TaskList from '@/features/taskmaster/components/TaskList';

import type { PRDFile, Task } from '@/features/taskmaster/types';
import type { BookmarkState } from '@/hooks/useBookmarks';
import type { DiffInfo } from '@/hooks/useCodeEditor';
import type { UnifiedImage } from '@/hooks/useImageOperations';
import type { InboundWsEventWithMeta } from '@/utils/websocket';
import type { SessionListItem, WsCommand, ProjectViewModel } from '@shared/models';

interface ContentPanelsProps {
  // Core props
  activeTab: string;
  shouldShowTasksTab?: boolean;
  projects: ProjectViewModel[];
  selectedProject: ProjectViewModel | null;
  selectedSession: SessionListItem | null;
  ws: WebSocket | null;
  sendMessage: (message: WsCommand) => void;
  messages: InboundWsEventWithMeta[];
  isMobile: boolean;
  isSplitEnabled: boolean;

  // File handling
  handleFileOpen: (
    filePath: string,
    diffInfo?: DiffInfo | null,
    imageList?: UnifiedImage[],
    currentImage?: UnifiedImage | null
  ) => void;

  // Input focus
  onInputFocusChange: (focused: boolean) => void;

  // SessionListItem Protection Props - properly typed to match MainContent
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

  // Split view
  onSplitChange: (enabled: boolean) => void;
  externalProjectSelect: ProjectViewModel | null;
  externalSessionSelect: SessionListItem | null;
  onExternalSelectHandled: () => void;

  // Tasks
  tasksEnabled: boolean;
  setActiveTab: (tab: string) => void;
  tasks?: Task[];
  handleTaskClick?: (task: Task) => void;
  currentProject: ProjectViewModel | null;
  refreshTasks?: () => void;
  handleShowPRDEditor?: () => void;
  existingPRDs?: PRDFile[];
  handleRefreshPRDs?: () => void;

  // Bookmark state notification
  onBookmarkStateChange?: (state: BookmarkState | null) => void;
}

const ContentPanels: React.FC<ContentPanelsProps> = ({
  activeTab,
  shouldShowTasksTab,
  projects,
  selectedProject,
  selectedSession,
  ws,
  sendMessage,
  messages,
  handleFileOpen,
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
  isSplitEnabled,
  onSplitChange,
  externalProjectSelect,
  externalSessionSelect,
  onExternalSelectHandled,
  isMobile,
  tasksEnabled,
  setActiveTab,
  // Task-related props
  tasks,
  handleTaskClick,
  currentProject,
  refreshTasks,
  handleShowPRDEditor,
  existingPRDs,
  handleRefreshPRDs,
  onBookmarkStateChange,
}) => {
  return (
    <>
      {/* Chat Tab Content */}
      <div className={`h-full ${activeTab === 'chat' ? 'block' : 'hidden'}`}>
        <ErrorBoundary showDetails={true}>
          <SplitSessionView
            projects={projects}
            selectedProject={selectedProject}
            selectedSession={selectedSession}
            ws={ws}
            sendMessage={sendMessage}
            messages={messages}
            onFileOpen={handleFileOpen}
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
            onShowAllTasks={tasksEnabled ? () => setActiveTab('tasks') : undefined}
            isSplitEnabled={isSplitEnabled && !isMobile}
            onSplitChange={onSplitChange}
            externalProjectSelect={externalProjectSelect}
            externalSessionSelect={externalSessionSelect}
            onExternalSelectHandled={onExternalSelectHandled}
            onBookmarkStateChange={onBookmarkStateChange}
          />
        </ErrorBoundary>
      </div>

      {/* Files Tab Content */}
      {activeTab === 'files' && (
        <div className="h-full overflow-hidden">
          <FileTree selectedProject={selectedProject} />
        </div>
      )}

      {/* CLI Tab Content */}
      {activeTab === 'cli' && (
        <div className="h-full w-full overflow-hidden">
          <StandaloneShell
            project={selectedProject ?? undefined}
            session={selectedSession ?? undefined}
            showHeader={false}
          />
        </div>
      )}

      {/* Git Tab Content */}
      {activeTab === 'git' && (
        <div className="h-full overflow-hidden">
          <GitPanel
            selectedProject={selectedProject}
            isMobile={isMobile}
            onFileOpen={handleFileOpen}
          />
        </div>
      )}

      {/* Tasks Tab Content */}
      {shouldShowTasksTab && (
        <div className={`h-full ${activeTab === 'tasks' ? 'block' : 'hidden'}`}>
          <div className="h-full flex flex-col overflow-hidden">
            <TaskList
              tasks={tasks || []}
              onTaskClick={handleTaskClick}
              showParentTasks={true}
              className="flex-1 overflow-y-auto p-4"
              currentProject={currentProject}
              onTaskCreated={refreshTasks}
              onShowPRDEditor={handleShowPRDEditor}
              existingPRDs={existingPRDs}
              onRefreshPRDs={handleRefreshPRDs}
            />
          </div>
        </div>
      )}

      {/* Archives Tab Content */}
      {activeTab === 'archives' && (
        <div className="h-full overflow-hidden">
          <ArchivesView />
        </div>
      )}

      {/* Preview Tab Content (commented out) */}
      <div className={`h-full overflow-hidden ${activeTab === 'preview' ? 'block' : 'hidden'}`}>
        {/* Preview content would go here */}
      </div>
    </>
  );
};

export default ContentPanels;
