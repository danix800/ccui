import React from 'react';
import ChatInterface from '../../features/chat/components/ChatInterface';
import ErrorBoundary from '../ErrorBoundary';
import PanelHeader from './PanelHeader';
import type { Message, Project, Session } from '../types/domain';

interface SessionPanelProps {
  autoExpandTools?: any[];
  autoScrollToBottom?: any;
  externalMessageUpdate?: any;
  isFocused?: boolean;
  messages?: Message[];
  onFileOpen?: () => void;
  onNavigateToSession?: () => void;
  onNewSession?: () => void;
  onProjectSelect?: () => void;
  onReplaceTemporarySession?: () => void;
  onSessionActive?: () => void;
  onSessionInactive?: () => void;
  onSessionNotProcessing?: () => void;
  onSessionProcessing?: () => void;
  onSessionSelect?: () => void;
  onShowSettings?: () => void;
  panel?: any;
  panelIndex?: number;
  processingSessions?: any[];
  projects?: Project[];
  sendByCtrlEnter?: any;
  sendMessage?: any;
  showRawParameters?: boolean;
  showThinking?: boolean;
  ws?: any[];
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
  isFocused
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
}

export default SessionPanel;