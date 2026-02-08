/**
 * ContentPanels.jsx - Content panels component for different tabs
 */

import React from 'react';
import ErrorBoundary from './ErrorBoundary';
import SplitSessionView from './SplitSessionView';
import FileTree from './FileTree';
import StandaloneShell from './StandaloneShell';
import GitPanel from '../features/git/components/GitPanel';
import TaskList from '../features/taskmaster/components/TaskList';
import type { Message, Project, Session, Task } from '../types/domain';

interface ContentPanelsProps {
  // Core props
  activeTab: string;
  shouldShowTasksTab?: boolean;
  projects: Project[];
  selectedProject: Project | null;
  selectedSession: Session | null;
  ws: WebSocket | null;
  sendMessage: (message: any) => void;
  messages: Message[];
  isMobile: boolean;
  isSplitEnabled: boolean;

  // File handling
  handleFileOpen: (filePath: string, diffInfo?: any, imageList?: any) => void;

  // Input focus
  onInputFocusChange: (focused: boolean) => void;

  // Session Protection Props - properly typed to match MainContent
  onSessionActive: (sessionId: string) => void;
  onSessionInactive: (sessionId: string) => void;
  onSessionProcessing: (sessionId: string) => void;
  onSessionNotProcessing: (sessionId: string) => void;
  processingSessions: Set<string>;
  onReplaceTemporarySession: (tempId: string, realId: string) => void;

  // Navigation and settings
  onNavigateToSession: (sessionId: string) => void;
  onShowSettings: () => void;

  // Chat settings
  autoExpandTools: boolean;
  showRawParameters: boolean;
  showThinking: boolean;
  autoScrollToBottom: boolean;
  sendByCtrlEnter: boolean;

  // External updates
  externalMessageUpdate: any;

  // Split view
  onSplitChange: (enabled: boolean) => void;
  externalProjectSelect: Project | null;
  externalSessionSelect: Session | null;
  onExternalSelectHandled: () => void;

  // Tasks
  tasksEnabled: boolean;
  setActiveTab: (tab: string) => void;
  tasks?: any[];
  handleTaskClick?: (task: any) => void;
  currentProject?: Project;
  refreshTasks?: () => void;
  handleShowPRDEditor?: () => void;
  existingPRDs?: any[];
  handleRefreshPRDs?: () => void;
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
  showThinking,
  autoScrollToBottom,
  sendByCtrlEnter,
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
  handleRefreshPRDs
 }) => {
  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* Chat Tab Content */}
      <div className={`h-full ${activeTab === 'chat' ? 'block' : 'hidden'} flex-1 flex flex-col min-h-0 overflow-hidden`}>
        <div data-testid="chat-area" className="h-full">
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
              showThinking={showThinking}
              autoScrollToBottom={autoScrollToBottom}
              sendByCtrlEnter={sendByCtrlEnter}
              externalMessageUpdate={externalMessageUpdate}
              onShowAllTasks={tasksEnabled ? () => setActiveTab('tasks') : null}
              isSplitEnabled={isSplitEnabled && !isMobile}
              onSplitChange={onSplitChange}
              externalProjectSelect={externalProjectSelect}
              externalSessionSelect={externalSessionSelect}
              onExternalSelectHandled={onExternalSelectHandled}
            />
          </ErrorBoundary>
        </div>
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
            project={selectedProject}
            session={selectedSession}
            showHeader={false}
          />
        </div>
      )}

      {/* Git Tab Content */}
      {activeTab === 'git' && (
        <div className="h-full overflow-hidden">
          <GitPanel selectedProject={selectedProject} isMobile={isMobile} onFileOpen={handleFileOpen} />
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

      {/* Preview Tab Content (commented out) */}
      <div className={`h-full overflow-hidden ${activeTab === 'preview' ? 'block' : 'hidden'}`}>
        {/* Preview content would go here */}
      </div>
    </div>
  );
}

export default ContentPanels;