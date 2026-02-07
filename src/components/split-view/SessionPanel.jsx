import React from 'react';
import ChatInterface from '../../features/chat/components/ChatInterface';
import ErrorBoundary from '../ErrorBoundary';
import PanelHeader from './PanelHeader';

/**
 * SessionPanel - Individual panel containing a ChatInterface
 * Note: memo removed because it was causing issues with session selection updates
 * The panel prop changes correctly but memo's shallow comparison was preventing re-renders
 */
function SessionPanel({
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
}) {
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