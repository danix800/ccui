import { useEffect } from 'react';

import { handleWsEvent } from '../../../handlers/messageHandlers/contractEventHandler';

import type { MessageHandlerDeps } from '../../../types/messageHandlers';
import type { RawMessage } from '../../../utils/messageConverter';
import type {
  WsMessage,
  SessionListItem,
  Project,
  PermissionRequest,
  PendingViewSession,
  TokenBudget,
  ChatMessage,
  SafeJsonResult,
} from '../types';
import type { MutableRefObject, RefObject } from 'react';

interface UseMessageProcessorProps {
  messages: WsMessage[];
  currentSessionId: string | null;
  selectedSession: SessionListItem | null;
  processingSessions: Set<string> | null;
  isLoading: boolean;
  pendingViewSessionRef: MutableRefObject<PendingViewSession | null>;
  isSystemSessionChangeRef: MutableRefObject<boolean>;
  provider: string;
  selectedProject: Project | null;
  autoScrollToBottom: boolean;
  scrollContainerRef: RefObject<HTMLElement>;
  isNearBottom: boolean;
  scrollToBottom: () => void;
  chatMessages: ChatMessage[];
  loadSessionMessages: (
    projectName: string,
    sessionId: string,
    loadMore?: boolean,
    provider?: string
  ) => Promise<RawMessage[]>;
  loadCursorSessionMessages: (projectPath: string, sessionId: string) => Promise<RawMessage[]>;
  authenticatedFetch: typeof fetch;
  decodeHtmlEntities: (text: string) => string;
  safeJsonParse: <T = unknown>(text: string) => SafeJsonResult<T>;
  streamBufferRef: MutableRefObject<string>;
  streamTimerRef: MutableRefObject<NodeJS.Timeout | null>;
  processedMessagesCountRef: MutableRefObject<number>;
  // Setters
  setIsLoading: (loading: boolean) => void;
  setCanAbortSession: (canAbort: boolean) => void;
  setChatMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  setPendingPermissionRequests: React.Dispatch<React.SetStateAction<PermissionRequest[]>>;
  setCurrentSessionId: (sessionId: string | null) => void;
  setIsSystemSessionChange: (isSystem: boolean) => void;
  setTokenBudget: (budget: TokenBudget | null) => void;
  // Streaming setters use simplified string state for UI rendering
  setStreamingMessage: (message: string) => void;
  setStreamingThinking: (thinking: string) => void;
  setClaudeStatus: (status: string | null) => void;
  setShowPermissionBanner: (show: boolean) => void;
  // Callbacks
  onReplaceTemporarySession?: (tempSessionId: string, realSessionId: string) => void;
  onNavigateToSession?: (projectId: string, sessionId: string) => void;
  onSessionInactive?: (sessionId: string) => void;
  onSessionNotProcessing?: (sessionId: string) => void;
}

/**
 * Custom hook to handle WebSocket message processing
 * Extracted from ChatInterface.jsx to reduce component complexity
 */
export function useMessageProcessor({
  messages,
  currentSessionId,
  selectedSession,
  processingSessions,
  isLoading,
  pendingViewSessionRef,
  isSystemSessionChangeRef,
  provider,
  selectedProject,
  autoScrollToBottom,
  scrollContainerRef,
  isNearBottom,
  scrollToBottom,
  chatMessages,
  loadSessionMessages,
  loadCursorSessionMessages,
  authenticatedFetch,
  decodeHtmlEntities,
  safeJsonParse,
  streamBufferRef,
  streamTimerRef,
  processedMessagesCountRef,
  // Setters
  setIsLoading,
  setCanAbortSession,
  setChatMessages,
  setPendingPermissionRequests,
  setCurrentSessionId,
  setIsSystemSessionChange,
  setTokenBudget,
  setStreamingMessage,
  setStreamingThinking,
  setClaudeStatus,
  setShowPermissionBanner,
  // Callbacks
  onReplaceTemporarySession,
  onNavigateToSession,
  onSessionInactive,
  onSessionNotProcessing,
}: UseMessageProcessorProps): void {
  // Processing sessions effect
  useEffect(() => {
    // Check both currentSessionId and selectedSession.id for split view support
    const activeSessionId = currentSessionId || selectedSession?.id;

    if (activeSessionId && processingSessions) {
      const shouldBeProcessing = processingSessions.has(activeSessionId);
      if (shouldBeProcessing && !isLoading) {
        setIsLoading(true);
        setCanAbortSession(true); // Assume processing sessions can be aborted
      }
    }
  }, [
    currentSessionId,
    selectedSession?.id,
    processingSessions,
    isLoading,
    setIsLoading,
    setCanAbortSession,
  ]);

  // Main message processing effect
  useEffect(() => {
    // Handle WebSocket messages - process all new messages since last update
    // This fixes the issue where batched React state updates would cause messages to be skipped
    const startIndex = processedMessagesCountRef.current;
    const newMessages = messages.slice(startIndex);

    if (newMessages.length === 0) {
      return;
    }

    // Update the processed count
    processedMessagesCountRef.current = messages.length;

    const handleBackgroundLifecycle = (sessionId: string) => {
      if (!sessionId) return;
      onSessionInactive?.(sessionId);
      onSessionNotProcessing?.(sessionId);
    };

    const deps = {
      setChatMessages,
      setIsLoading,
      setCanAbortSession,
      setPendingPermissionRequests,
      setCurrentSessionId,
      setIsSystemSessionChange,
      setTokenBudget,
      setStreamingMessage,
      setStreamingThinking,
      setClaudeStatus,
      setShowPermissionBanner,
      currentSessionId,
      activeViewSessionId:
        selectedSession?.id || currentSessionId || pendingViewSessionRef.current?.sessionId || null,
      pendingViewSessionRef,
      isSystemSessionChangeRef,
      onReplaceTemporarySession,
      onProjectsUpdated: undefined,
      onNavigateToSession,
      onSessionInactive,
      onSessionNotProcessing,
      provider,
      authenticatedFetch,
      decodeHtmlEntities,
      safeJsonParse,
      streamBufferRef,
      streamTimerRef,
      isLoading,
      autoReloadOnExternal: false,
      chatMessages,
      loadSessionMessages,
      loadCursorSessionMessages,
      selectedProject,
      autoScrollToBottom,
      scrollContainerRef,
      isNearBottom,
      scrollToBottom,
    } as unknown as MessageHandlerDeps;

    // Process each new message
    for (const event of newMessages) {
      const activeViewSessionId = deps.activeViewSessionId;

      // Allow messages for the active session, or if we're in a "pending" new session state
      // and the message belongs to the newly created session
      const isGlobalEvent =
        event.type === 'projects.updated' ||
        event.type === 'token.budget' ||
        event.type === 'system.progress' ||
        event.type === 'sessions.active' ||
        event.type === 'session.created';

      const isCrossSessionEvent = event.type.startsWith('permission.');

      if (!isGlobalEvent && !isCrossSessionEvent) {
        const messageSessionId = event.sessionId ?? null;
        const isMatchingCurrentSession =
          Boolean(currentSessionId) && messageSessionId === currentSessionId;

        if (!activeViewSessionId) {
          if (event.type === 'session.status' && messageSessionId && !event.isProcessing) {
            handleBackgroundLifecycle(messageSessionId);
          }
          continue;
        }

        if (
          !messageSessionId ||
          (messageSessionId !== activeViewSessionId && !isMatchingCurrentSession)
        ) {
          if (event.type === 'session.status' && messageSessionId && !event.isProcessing) {
            handleBackgroundLifecycle(messageSessionId);
          }
          continue;
        }
      }

      handleWsEvent(event, deps);
    }
  }, [
    messages,
    currentSessionId,
    selectedSession,
    isLoading,
    pendingViewSessionRef,
    isSystemSessionChangeRef,
    provider,
    selectedProject,
    autoScrollToBottom,
    scrollContainerRef,
    isNearBottom,
    scrollToBottom,
    chatMessages,
    loadSessionMessages,
    loadCursorSessionMessages,
    authenticatedFetch,
    decodeHtmlEntities,
    safeJsonParse,
    streamBufferRef,
    streamTimerRef,
    processedMessagesCountRef,
    setChatMessages,
    setIsLoading,
    setCanAbortSession,
    setPendingPermissionRequests,
    setCurrentSessionId,
    setIsSystemSessionChange,
    setTokenBudget,
    setStreamingMessage,
    setStreamingThinking,
    setClaudeStatus,
    setShowPermissionBanner,
    onReplaceTemporarySession,
    onNavigateToSession,
    onSessionInactive,
    onSessionNotProcessing,
  ]);
}
