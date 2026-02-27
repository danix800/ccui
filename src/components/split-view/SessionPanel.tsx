import React from 'react';

import ChatInterface from '../../features/chat/components/ChatInterface';
import ErrorBoundary from '../ErrorBoundary';

import PanelHeader from './PanelHeader';

import type { Project, Session } from '../../types/components';
import type { WebSocketMessage } from '../../utils/websocket';
import type { DiffInfo } from '@/hooks/useCodeEditor';

type PanelData = {
  id: string;
  project: Project | null;
  session: Session | null;
};

interface SessionPanelProps {
  panel: PanelData; // Panel state object
  panelIndex: number;
  projects: Project[];
  ws: WebSocket | null;
  sendMessage: (message: unknown) => void;
  messages: WebSocketMessage[];

  // Panel management callbacks
  onProjectSelect: (panelId: string, project: Project) => void;
  onSessionSelect: (panelId: string, session: Session | null) => void;
  onNewSession: (panelId: string) => void;

  // Session Protection Props - properly typed
  onSessionActive: (
    sessionId: string,
    context?: { projectName?: string; session?: Session }
  ) => void;
  onSessionInactive: (sessionId: string) => void;
  onSessionProcessing: (sessionId: string) => void;
  onSessionNotProcessing: (sessionId: string) => void;
  processingSessions: Set<string>;
  onReplaceTemporarySession: (tempId: string, realId: string) => void;

  // Navigation and file handling
  onNavigateToSession: (projectId: string, sessionId: string) => void;
  onFileOpen: (filePath: string, diffInfo?: DiffInfo | null, imageList?: string[]) => void;
  onShowSettings: () => void;

  // Chat settings
  autoExpandTools: boolean;
  showRawParameters: boolean;
  showThinking: boolean;
  autoScrollToBottom: boolean;
  sendByCtrlEnter: boolean;

  // External updates and focus state
  externalMessageUpdate: number;
  isFocused: boolean;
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
  showThinking,
  autoScrollToBottom,
  sendByCtrlEnter,
  externalMessageUpdate,
  isFocused,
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
            showThinking={showThinking}
            autoScrollToBottom={autoScrollToBottom}
            sendByCtrlEnter={sendByCtrlEnter}
            externalMessageUpdate={externalMessageUpdate}
            // Panel-specific: identify which panel this ChatInterface belongs to
            panelId={panel.id}
            // Focus state: only focused panel should handle ESC to stop
            isFocused={isFocused}
          />
        </ErrorBoundary>
      </div>
    </div>
  );
};

export default SessionPanel;
