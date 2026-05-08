import { useEffect } from 'react';

import { handleWsEvent } from '@/handlers/messageHandlers/contractEventHandler';
import { setResponseMetrics } from '@/hooks/useResponseMetrics';

import type { PendingViewSession, SafeJsonResult } from '@/features/chat/types';
import type { MessageHandlerDeps } from '@/types/messageHandlers';
import type { FetchOptions } from '@/utils/api';
import type { RawMessage } from '@/utils/messageConverter';
import type { InboundWsEventWithMeta } from '@/utils/websocket';
import type { SessionListItem } from '@shared/models';
import type { MutableRefObject, RefObject } from 'react';

function asUnknown<T>(value: T): unknown {
  return value;
}

function cast<T>(value: unknown): T {
  return value as T;
}

interface UseMessageProcessorProps<TChatMessage, TPermissionRequest, TTokenBudget> {
  messages: InboundWsEventWithMeta[];
  currentSessionId: string | null;
  selectedSession: SessionListItem | null;
  processingSessions: Set<string> | null;
  isLoading: boolean;
  pendingViewSessionRef: MutableRefObject<PendingViewSession | null>;
  isSystemSessionChangeRef: MutableRefObject<boolean>;
  provider: MessageHandlerDeps['provider'];
  selectedProject: MessageHandlerDeps['selectedProject'];
  autoScrollToBottom: boolean;
  scrollContainerRef: RefObject<HTMLElement>;
  isNearBottom: () => boolean;
  scrollToBottom: () => void;
  chatMessages: TChatMessage[];
  loadSessionMessages: (
    projectName: string,
    sessionId: string,
    loadMore?: boolean,
    provider?: string
  ) => Promise<RawMessage[]>;
  loadCursorSessionMessages: (projectPath: string, sessionId: string) => Promise<RawMessage[]>;
  authenticatedFetch: (url: string, options?: FetchOptions) => Promise<Response>;
  decodeHtmlEntities: (text: string) => string;
  safeJsonParse: <T = unknown>(text: string) => SafeJsonResult<T>;
  streamBufferRef: MutableRefObject<string>;
  streamTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
  processedMessagesCountRef: MutableRefObject<number>;
  // Setters
  setIsLoading: (loading: boolean) => void;
  setCanAbortSession: (canAbort: boolean) => void;
  setChatMessages: React.Dispatch<React.SetStateAction<TChatMessage[]>>;
  setPendingPermissionRequests: React.Dispatch<React.SetStateAction<TPermissionRequest[]>>;
  setCurrentSessionId: (sessionId: string | null) => void;
  setIsSystemSessionChange: (isSystem: boolean) => void;
  setTokenBudget: React.Dispatch<React.SetStateAction<TTokenBudget>>;
  // Streaming setters use simplified string state for UI rendering
  setStreamingMessage: (message: string) => void;
  setStreamingThinking: (thinking: string) => void;
  setClaudeStatus: (status: string | null) => void;
  setIsCompacting: (isCompacting: boolean) => void;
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
export function useMessageProcessor<
  TChatMessage = unknown,
  TPermissionRequest = unknown,
  TTokenBudget = unknown,
>({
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
  setIsCompacting,
  setShowPermissionBanner,
  // Callbacks
  onReplaceTemporarySession,
  onNavigateToSession,
  onSessionInactive,
  onSessionNotProcessing,
}: UseMessageProcessorProps<TChatMessage, TPermissionRequest, TTokenBudget>): void {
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
    // Track by monotonic `_receivedAt` marker instead of array length.
    // Message arrays are capped; once capped, length may stop increasing.
    const lastSeenMarker = processedMessagesCountRef.current;
    const newMessages = messages.filter((message) => message._receivedAt > lastSeenMarker);

    if (newMessages.length === 0) {
      return;
    }

    // Update marker to latest processed event.
    processedMessagesCountRef.current =
      newMessages[newMessages.length - 1]?._receivedAt ?? lastSeenMarker;

    const handleBackgroundLifecycle = (sessionId: string) => {
      if (!sessionId) return;
      onSessionInactive?.(sessionId);
      onSessionNotProcessing?.(sessionId);
    };

    const deps: MessageHandlerDeps = {
      setChatMessages: (updater) => {
        setChatMessages(cast<React.SetStateAction<TChatMessage[]>>(asUnknown(updater)));
      },
      setIsLoading,
      setCanAbortSession,
      setPendingPermissionRequests: (updater) => {
        setPendingPermissionRequests(
          cast<React.SetStateAction<TPermissionRequest[]>>(asUnknown(updater))
        );
      },
      setCurrentSessionId,
      setIsSystemSessionChange,
      setTokenBudget: (budget) => {
        setTokenBudget(cast<React.SetStateAction<TTokenBudget>>(asUnknown(budget)));
      },
      setStreamingMessage,
      setStreamingThinking,
      setClaudeStatus,
      setIsCompacting,
      setShowPermissionBanner,
      currentSessionId,
      activeViewSessionId:
        selectedSession?.id || currentSessionId || pendingViewSessionRef.current?.sessionId || null,
      pendingViewSessionRef,
      isSystemSessionChangeRef,
      onReplaceTemporarySession,
      onProjectsUpdated: undefined,
      onNavigateToSession: onNavigateToSession
        ? (sessionId) => onNavigateToSession(selectedProject?.id ?? '', sessionId)
        : undefined,
      onSessionInactive,
      onSessionNotProcessing,
      onResponseMetrics: setResponseMetrics,
      authenticatedFetch: (url, options) => {
        return authenticatedFetch(url, cast<FetchOptions | undefined>(asUnknown(options)));
      },
      decodeHtmlEntities,
      safeJsonParse,
      streamBufferRef,
      streamTimerRef,
      isLoading,
      autoReloadOnExternal: false,
      loadSessionMessages,
      loadCursorSessionMessages,
      selectedProject,
      autoScrollToBottom,
      scrollContainerRef,
      isNearBottom,
      scrollToBottom,
      provider,
      chatMessages: cast<MessageHandlerDeps['chatMessages']>(asUnknown(chatMessages)),
    };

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
    setIsCompacting,
    setShowPermissionBanner,
    onReplaceTemporarySession,
    onNavigateToSession,
    onSessionInactive,
    onSessionNotProcessing,
  ]);
}
