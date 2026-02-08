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
  // Task-related props
  tasks?: any[];
  activeTab?: any;
  autoExpandTools?: any[];
  autoScrollToBottom?: any;
  currentProject?: any;
  existingPRDs?: any[];
  externalMessageUpdate?: any;
  externalProjectSelect?: any;
  externalSessionSelect?: any;
  handleFileOpen?: any;
  handleRefreshPRDs?: any[];
  handleShowPRDEditor?: any;
  handleTaskClick?: any;
  isMobile?: boolean;
  isSplitEnabled?: boolean;
  messages?: Message[];
  onExternalSelectHandled?: () => void;
  onInputFocusChange?: () => void;
  onNavigateToSession?: () => void;
  onReplaceTemporarySession?: () => void;
  onSessionActive?: () => void;
  onSessionInactive?: () => void;
  onSessionNotProcessing?: () => void;
  onSessionProcessing?: () => void;
  onShowSettings?: () => void;
  onSplitChange?: () => void;
  processingSessions?: any[];
  projects?: Project[];
  refreshTasks?: any[];
  selectedProject?: any;
  selectedSession?: any;
  sendByCtrlEnter?: any;
  sendMessage?: any;
  setActiveTab?: any;
  shouldShowTasksTab?: boolean;
  showRawParameters?: boolean;
  showThinking?: boolean;
  tasksEnabled?: any;
  ws?: any[];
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