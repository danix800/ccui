import { useEffect, useState } from 'react';
import { useWebSocketContext } from '../contexts/WebSocketContext';

/**
 * Custom hook for handling App-specific WebSocket messages
 * Manages loading progress and external message updates
 */
export const useAppWebSocket = (
  updateProjectsFromWebSocket,
  selectedSession,
  selectedProject,
  activeSessions,
  setExternalMessageUpdate
) => {
  const { messages } = useWebSocketContext();
  const [loadingProgress, setLoadingProgress] = useState(null);

  useEffect(() => {
    if (messages.length > 0) {
      const latestMessage = messages[messages.length - 1];

      // Handle loading progress updates
      if (latestMessage.type === 'loading_progress') {
        setLoadingProgress(latestMessage);
        if (latestMessage.phase === 'complete') {
          setTimeout(() => {
            setLoadingProgress(null);
          }, 500);
        }
        return;
      }

      if (latestMessage.type === 'projects_updated') {
        // External Session Update Detection: Check if the changed file is the current session's JSONL
        // If so, and the session is not active, trigger a message reload in ChatInterface
        if (latestMessage.changedFile && selectedSession && selectedProject) {
          // Extract session ID from changedFile (format: "project-name/session-id.jsonl")
          const normalized = latestMessage.changedFile.replace(/\\/g, '/');
          const changedFileParts = normalized.split('/');

          if (changedFileParts.length >= 2) {
            const filename = changedFileParts[changedFileParts.length - 1];
            const changedSessionId = filename.replace('.jsonl', '');

            // Check if this is the currently-selected session
            if (changedSessionId === selectedSession.id) {
              const isSessionActive = activeSessions.has(selectedSession.id);

              if (!isSessionActive) {
                // Session is not active - safe to reload messages
                setExternalMessageUpdate(prev => prev + 1);
              }
            }
          }
        }

        // Update projects through the projects hook
        updateProjectsFromWebSocket(
          latestMessage.projects,
          selectedProject,
          selectedSession,
          activeSessions
        );
      }
    }
  }, [
    messages,
    updateProjectsFromWebSocket,
    selectedSession,
    selectedProject,
    activeSessions,
    setExternalMessageUpdate
  ]);

  return {
    loadingProgress
  };
};