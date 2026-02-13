import { useEffect, useRef } from 'react';

import { useWebSocketContext } from '../../../contexts/WebSocketContext';

interface Session {
  session_id: string;
  project_path: string;
  created_at: string;
  updated_at: string;
  id?: string;
  [key: string]: unknown;
}

interface Project {
  id: string;
}

/**
 * Custom hook for handling App-specific WebSocket messages
 * After Milestone 4 refactoring, this hook now only tracks loadId for
 * filtering progress events. The actual handling is done by contractEventHandler.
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
): { loadingProgress: null } => {
  const { messages } = useWebSocketContext();

  // Track the loadId we're following to filter out progress from other loading operations
  // This is kept for legacy compatibility but actual progress handling is in contractEventHandler
  const trackedLoadIdRef = useRef<string | null>(null);

  useEffect(() => {
    // Legacy event tracking logic kept for reference but not actively used
    // All WebSocket event handling is now done through contractEventHandler
    // This hook remains for compatibility during the refactoring transition
  }, [messages]);

  return {
    // Return null as loading progress is now handled by contractEventHandler
    // and passed through MessageHandlerDeps
    loadingProgress: null,
  };
};
