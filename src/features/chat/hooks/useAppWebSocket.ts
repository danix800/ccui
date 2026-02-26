import { useEffect, useRef } from 'react';

import { useWebSocketContext } from '../../../contexts/useWebSocketContext';
import { createMessageHandler } from '../../../handlers/messageHandlers';

import type { Project, Session } from '../../../types/components';

/**
 * Custom hook for handling App-specific WebSocket messages
 * Handles global WsEvent messages even when ChatInterface isn't mounted
 * (e.g. initial project discovery progress / projects.updated broadcasts).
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
  setExternalMessageUpdate: (updater: (prev: number) => number) => void,
  setLoadingProgress?: (progress: any) => void
): { loadingProgress: null } => {
  const { messages } = useWebSocketContext();

  const processedCountRef = useRef<number>(0);

  useEffect(() => {
    const startIndex = processedCountRef.current;
    const newMessages = messages.slice(startIndex);
    if (newMessages.length === 0) return;

    processedCountRef.current = messages.length;

    const handler = createMessageHandler({
      // No-op setters for chat-specific UI (this hook is global)
      setChatMessages: () => {},
      setIsLoading: () => {},
      setCanAbortSession: () => {},
      setClaudeStatus: () => {},
      setCurrentSessionId: () => {},
      setIsSystemSessionChange: () => {},
      setTokenBudget: () => {},
      setStreamingMessage: () => {},
      setStreamingThinking: () => {},
      setPendingPermissionRequests: () => {},
      setShowPermissionBanner: () => {},

      currentSessionId: (selectedSession as any)?.id ?? null,
      activeViewSessionId: (selectedSession as any)?.id ?? null,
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
      updateProjectsFromWebSocket: updateProjectsFromWebSocket as any,
      setLoadingProgress,
    } as any);

    for (const msg of newMessages) {
      handler(msg as any);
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
