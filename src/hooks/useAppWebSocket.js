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
  setExternalMessageUpdate,
  currentLoadId // Add currentLoadId parameter
) => {
  const { messages } = useWebSocketContext();
  const [loadingProgress, setLoadingProgress] = useState(null);

  useEffect(() => {
    if (messages.length > 0) {
      const latestMessage = messages[messages.length - 1];

      // Handle loading progress updates
      if (latestMessage.type === 'loading_progress') {
        // Only process progress updates that match our current loadId
        // If no currentLoadId is set yet, accept any progress updates (initial load)
        // If currentLoadId is set but message has no loadId, ignore (old format)
        // If both have loadIds but they don't match, ignore (other client's operation)
        if (currentLoadId && latestMessage.loadId && latestMessage.loadId !== currentLoadId) {
          return; // Ignore progress updates from other operations
        }

        // Use functional update to ensure monotonic progress
        // This prevents race conditions when multiple parallel operations
        // send progress updates that might arrive out of order
        setLoadingProgress(prev => {
          // Always accept 'complete' phase to ensure progress finishes
          if (latestMessage.phase === 'complete') {
            return latestMessage;
          }
          // Accept if no previous progress or if progress is increasing
          if (!prev || latestMessage.current >= prev.current) {
            return latestMessage;
          }
          // Ignore backward progress (out-of-order updates)
          return prev;
        });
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
    setExternalMessageUpdate,
    currentLoadId
  ]);

  return {
    loadingProgress
  };
};