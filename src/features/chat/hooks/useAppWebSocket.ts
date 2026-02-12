import { useEffect, useState, useRef } from 'react';

import { useWebSocketContext } from '../../../contexts/WebSocketContext';

interface LoadingProgress {
  type: string;
  loadId: string;
  current: number;
  total: number;
  phase: string;
  message?: string;
}

interface Session {
  id: string;
}

interface Project {
  id: string;
}

interface WebSocketMessage {
  type?: string;
  loadId?: string;
  current?: number;
  total?: number;
  phase?: string;
  changedFile?: string;
  projects?: any[];
  [key: string]: unknown;
}

/**
 * Custom hook for handling App-specific WebSocket messages
 * Manages loading progress and external message updates
 */
export const useAppWebSocket = (
  updateProjectsFromWebSocket: (
    projects: any[],
    selectedProject: Project | null,
    selectedSession: Session | null,
    activeSessions: Set<string>
  ) => void,
  selectedSession: Session | null,
  selectedProject: Project | null,
  activeSessions: Set<string>,
  setExternalMessageUpdate: (updater: (prev: number) => number) => void
): { loadingProgress: LoadingProgress | null } => {
  const { messages } = useWebSocketContext();
  const [loadingProgress, setLoadingProgress] = useState<LoadingProgress | null>(null);

  // Track the loadId we're following to filter out progress from other loading operations
  const trackedLoadIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (messages.length > 0) {
      const latestMessage: WebSocketMessage = messages[messages.length - 1];

      // Handle loading progress updates
      if (latestMessage.type === 'loading_progress') {
        const messageLoadId = latestMessage.loadId;

        // If we're not tracking any loadId yet, start tracking the first one we see
        // that appears to be near the start of loading (current <= 3)
        if (trackedLoadIdRef.current === null) {
          if ((latestMessage.current ?? 0) <= 3 && latestMessage.phase !== 'complete') {
            trackedLoadIdRef.current = messageLoadId ?? null;
          } else if (latestMessage.phase === 'complete') {
            // If we see a complete signal while not tracking, just clear progress and don't track
            setLoadingProgress(latestMessage as LoadingProgress);
            setTimeout(() => setLoadingProgress(null), 500);
            return;
          } else {
            // Mid-stream progress without tracking - ignore it
            return;
          }
        }

        // Only accept progress from the loadId we're tracking
        if (messageLoadId !== trackedLoadIdRef.current) {
          // Check if this looks like a new, fresher loading operation starting
          if ((latestMessage.current ?? 0) <= 2 && latestMessage.phase !== 'complete') {
            // Switch to tracking the new loading operation
            trackedLoadIdRef.current = messageLoadId ?? null;
          } else {
            // Ignore progress from other loading operations
            return;
          }
        }

        // Use functional update for monotonic progress within the same loadId
        setLoadingProgress((prev) => {
          if (latestMessage.phase === 'complete') {
            return latestMessage as LoadingProgress;
          }
          if (!prev || (latestMessage.current ?? 0) >= prev.current) {
            return latestMessage as LoadingProgress;
          }
          return prev;
        });

        if (latestMessage.phase === 'complete') {
          // Reset tracking so next load operation can be tracked
          trackedLoadIdRef.current = null;
          setTimeout(() => setLoadingProgress(null), 500);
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
                setExternalMessageUpdate((prev) => prev + 1);
              }
            }
          }
        }

        // Update projects through the projects hook
        updateProjectsFromWebSocket(
          latestMessage.projects ?? [],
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
  ]);

  return {
    loadingProgress,
  };
};
