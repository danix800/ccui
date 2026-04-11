import { useEffect, useRef } from 'react';

import { useWebSocketContext } from '@/contexts/useWebSocketContext';
import { createMessageHandler } from '@/handlers/messageHandlers';

import type { LoadingProgress } from '@/types/loading-progress';
import type { ProjectViewModel, SessionListItem } from '@shared/models';
import type React from 'react';
import type { SetStateAction } from 'react';

/**
 * Custom hook for handling App-specific WebSocket messages
 * Handles global WsEvent messages even when ChatInterface isn't mounted
 * (e.g. initial project discovery progress / projects.updated broadcasts).
 */
export const useAppWebSocket = (
  updateProjectsFromWebSocket: (
    projects: ProjectViewModel[],
    selectedProject: ProjectViewModel | null,
    selectedSession: SessionListItem | null,
    activeSessions: Set<string>
  ) => void,
  selectedSession: SessionListItem | null,
  selectedProject: ProjectViewModel | null,
  activeSessions: Set<string>,
  setExternalMessageUpdate: React.Dispatch<SetStateAction<number>>,
  setLoadingProgress?: (progress: LoadingProgress | null) => void
): { loadingProgress: null } => {
  const { messages } = useWebSocketContext();

  const lastProcessedMarkerRef = useRef<number>(0);

  useEffect(() => {
    const lastSeenMarker = lastProcessedMarkerRef.current;
    const newMessages = messages.filter((message) => message._receivedAt > lastSeenMarker);
    if (newMessages.length === 0) return;

    lastProcessedMarkerRef.current =
      newMessages[newMessages.length - 1]?._receivedAt ?? lastSeenMarker;

    const handler = createMessageHandler({
      // No-op setters for chat-specific UI (this hook is global)
      setChatMessages: () => {},
      setIsLoading: () => {},
      setCanAbortSession: () => {},
      setClaudeStatus: () => {},
      setIsCompacting: () => {},
      setCurrentSessionId: () => {},
      setIsSystemSessionChange: () => {},
      setTokenBudget: () => {},
      setStreamingMessage: () => {},
      setStreamingThinking: () => {},
      setPendingPermissionRequests: () => {},
      setShowPermissionBanner: () => {},

      currentSessionId: selectedSession?.id ?? null,
      activeViewSessionId: selectedSession?.id ?? null,
      isLoading: false,
      autoReloadOnExternal: false,
      chatMessages: [],
      selectedProject,
      provider: 'claude',
      activeSessions,
      selectedSession,

      pendingViewSessionRef: { current: {} },
      isSystemSessionChangeRef: { current: false },
      streamBufferRef: { current: '' },
      streamTimerRef: { current: null },
      scrollContainerRef: { current: null },

      authenticatedFetch: async () => new Response(),
      decodeHtmlEntities: (t: string) => t,
      safeJsonParse: (t: string) => t,
      loadSessionMessages: async () => [],
      loadCursorSessionMessages: async () => [],

      autoScrollToBottom: false,
      isNearBottom: () => true,
      scrollToBottom: () => {},

      setExternalMessageUpdate,
      updateProjectsFromWebSocket,
      setLoadingProgress,
    });

    for (const msg of newMessages) {
      handler(msg);
    }
  }, [
    messages,
    activeSessions,
    selectedProject,
    selectedSession,
    setExternalMessageUpdate,
    setLoadingProgress,
    updateProjectsFromWebSocket,
  ]);

  return {
    // Loading progress is stored in useProjects via setLoadingProgress callback
    loadingProgress: null,
  };
};
