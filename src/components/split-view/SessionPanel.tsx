import React from 'react';

import ErrorBoundary from '@/components/ErrorBoundary';
import PanelHeader from '@/components/split-view/PanelHeader';
import ChatInterface from '@/features/chat/components/ChatInterface';

import type { DiffInfo } from '@/hooks/useCodeEditor';
import type { UnifiedImage } from '@/hooks/useImageOperations';
import type { InboundWsEventWithMeta } from '@/utils/websocket';
import type { WsCommand, ProjectViewModel, SessionListItem } from '@shared/models';

type PanelData = {
  id: string;
  project: ProjectViewModel | null;
  session: SessionListItem | null;
};

interface SessionPanelProps {
  panel: PanelData; // Panel state object
  panelIndex: number;
  projects: ProjectViewModel[];
  ws: WebSocket | null;
  sendMessage: (message: WsCommand) => void;
  messages: InboundWsEventWithMeta[];

  // Panel management callbacks
  onProjectSelect: (panelId: string, project: ProjectViewModel) => void;
  onSessionSelect: (panelId: string, session: SessionListItem | null) => void;
  onNewSession: (panelId: string) => void;

  // SessionListItem Protection Props - properly typed
  onSessionActive: (
    sessionId: string,
    context?: { projectName?: string; session?: SessionListItem }
  ) => void;
  onSessionInactive: (sessionId: string) => void;
  onSessionProcessing: (sessionId: string) => void;
  onSessionNotProcessing: (sessionId: string) => void;
  processingSessions: Set<string>;
  onReplaceTemporarySession: (tempId: string, realId: string) => void;

  // Navigation and file handling
  onNavigateToSession: (projectId: string, sessionId: string) => void;
  onFileOpen: (
    filePath: string,
    diffInfo?: DiffInfo | null,
    imageList?: UnifiedImage[],
    currentImage?: UnifiedImage | null
  ) => void;
  onShowSettings: () => void;

  // Chat settings
  autoExpandTools: boolean;
  showRawParameters: boolean;
  showBashOutput: boolean;
  showThinking: boolean;
  autoScrollToBottom: boolean;
  sendByCtrlEnter: boolean;
  inputAutoHide?: boolean;

  // External updates and focus state
  externalMessageUpdate: number;
  isFocused: boolean;

  // Split view
  isSplitEnabled?: boolean;
  onSplitChange?: (enabled: boolean) => void;
}

/**
 * SessionPanel - Individual panel containing a ChatInterface
 * Note: memo removed because it was causing issues with session selection updates
 * The panel prop changes correctly but memo's shallow comparison was preventing re-renders
 */
const SessionPanel: React.FC<SessionPanelProps> = ({
  panel,
  panelIndex,
  projects,
  ws,
  sendMessage,
  messages,
  onProjectSelect,
  onSessionSelect,
  onNewSession,
  onSessionActive,
  onSessionInactive,
  onSessionProcessing,
  onSessionNotProcessing,
  processingSessions,
  onReplaceTemporarySession,
  onNavigateToSession,
  onFileOpen,
  onShowSettings,
  autoExpandTools,
  showRawParameters,
  showBashOutput,
  showThinking,
  autoScrollToBottom,
  sendByCtrlEnter,
  inputAutoHide,
  externalMessageUpdate,
  isFocused,
  isSplitEnabled,
  onSplitChange,
}) => {
  return (
    <div className="flex flex-col min-w-0 h-full bg-white dark:bg-gray-900">
      <PanelHeader
        panelIndex={panelIndex}
        projects={projects}
        selectedProject={panel.project}
        selectedSession={panel.session}
        onProjectSelect={(project) => onProjectSelect(panel.id, project)}
        onSessionSelect={(session) => onSessionSelect(panel.id, session)}
        onNewSession={() => onNewSession(panel.id)}
      />

      <div className="flex-1 min-h-0 overflow-hidden">
        <ErrorBoundary showDetails={true}>
          <ChatInterface
            selectedProject={panel.project}
            selectedSession={panel.session}
            ws={ws}
            sendMessage={sendMessage}
            messages={messages}
            onFileOpen={onFileOpen}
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
            // Panel-specific: identify which panel this ChatInterface belongs to
            panelId={panel.id}
            // Focus state: only focused panel should handle ESC to stop
            isFocused={isFocused}
            isSplitEnabled={isSplitEnabled}
            onSplitChange={onSplitChange}
          />
        </ErrorBoundary>
      </div>
    </div>
  );
};

export default SessionPanel;
