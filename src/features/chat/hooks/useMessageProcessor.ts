import { useEffect } from 'react';

import { createMessageHandler } from '../../../handlers/messageHandlers';

import type { RawMessage } from '../../../utils/messageConverter';
import type {
  WsMessage,
  Session,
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
  selectedSession: Session | null;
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
  onNavigateToSession?: (sessionId: string) => void;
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

    // Process each new message
    for (const latestMessage of newMessages) {
      const messageData = (latestMessage.data?.message || latestMessage.data) as
        | {
            type?: string;
            subtype?: string;
            session_id?: string;
            [key: string]: unknown;
          }
        | undefined;

      // Filter messages by session ID to prevent cross-session interference
      // Skip filtering for global messages that apply to all sessions
      // session-status is included because it's a response to check-session-status request
      // NOTE: These are legacy message types. Contract events (WsEvent) are handled
      // separately by contractEventHandler and don't go through this filtering logic.
      const globalMessageTypes = [
        'projects_updated',
        'taskmaster-project-updated',
        'session-created',
        'session-status',
      ];
      const isGlobalMessage = globalMessageTypes.includes(latestMessage.type);

      // Legacy lifecycle message types - these have contract equivalents
      // but may still arrive in legacy format during transition period
      const lifecycleMessageTypes = new Set([
        'claude-complete', // -> session.status (isProcessing: false)
        'codex-complete', // -> session.status (isProcessing: false)
        'cursor-result', // -> session.status (isProcessing: false)
        'session-aborted', // -> session.status (isProcessing: false)
        'claude-error', // -> error
        'cursor-error', // -> error
        'codex-error', // -> error
      ]);

      // Permission messages should be stored for all sessions so users can see them when switching
      // These are still using legacy format and don't have contract equivalents yet
      const crossSessionMessageTypes = new Set([
        'claude-permission-request',
        'claude-permission-cancelled',
        'claude-permission-auto-allowed',
        'claude-permission-auto-denied',
        'claude-permission-timeout-fallback',
      ]);

      const isClaudeSystemInit =
        latestMessage.type === 'claude-response' &&
        messageData &&
        messageData.type === 'system' &&
        messageData.subtype === 'init';
      const isCursorSystemInit =
        latestMessage.type === 'cursor-system' &&
        latestMessage.data &&
        latestMessage.data.type === 'system' &&
        latestMessage.data.subtype === 'init';

      const systemInitSessionId = isClaudeSystemInit
        ? messageData?.session_id
        : isCursorSystemInit
          ? latestMessage.data?.session_id
          : null;

      const activeViewSessionId =
        selectedSession?.id || currentSessionId || pendingViewSessionRef.current?.sessionId || null;

      // Allow messages for the active session, or if we're in a "pending" new session state
      // and the message belongs to the newly created session
      const isSystemInitForView =
        systemInitSessionId &&
        (!activeViewSessionId || systemInitSessionId === activeViewSessionId);

      // CRITICAL FIX: Allow response messages for the active session even if selectedSession.id
      // hasn't updated yet (e.g. during new session creation/navigation)
      const isResponseForActiveSession =
        (latestMessage.type === 'claude-response' || latestMessage.type === 'cursor-response') &&
        latestMessage.sessionId &&
        (latestMessage.sessionId === activeViewSessionId ||
          latestMessage.sessionId === currentSessionId);

      const shouldBypassSessionFilter =
        isGlobalMessage || isSystemInitForView || isResponseForActiveSession;

      const isUnscopedError =
        !latestMessage.sessionId &&
        pendingViewSessionRef.current &&
        !pendingViewSessionRef.current.sessionId &&
        (latestMessage.type === 'claude-error' ||
          latestMessage.type === 'cursor-error' ||
          latestMessage.type === 'codex-error');

      const handleBackgroundLifecycle = (sessionId: string) => {
        if (!sessionId) return;
        if (onSessionInactive) {
          onSessionInactive(sessionId);
        }
        if (onSessionNotProcessing) {
          onSessionNotProcessing(sessionId);
        }
      };

      if (!shouldBypassSessionFilter) {
        // Allow cross-session messages (like permission requests) to be processed regardless of current view
        const isCrossSessionMessage =
          crossSessionMessageTypes.has(latestMessage.type) && latestMessage.sessionId;

        // Permission requests without sessionId can arrive in new sessions before the session ID is captured.
        // Allow them through when:
        // 1. We have a pending view (user started a new conversation), OR
        // 2. We're actively loading (user sent a message to an existing session but session ID hasn't been
        //    captured yet in the permission request - race condition in canUseTool)
        const isUnscopedPermissionRequest =
          !latestMessage.sessionId &&
          (pendingViewSessionRef.current || isLoading) &&
          crossSessionMessageTypes.has(latestMessage.type);

        if (!activeViewSessionId) {
          // No session in view; ignore session-scoped traffic (except cross-session messages).
          if (latestMessage.sessionId && lifecycleMessageTypes.has(latestMessage.type)) {
            handleBackgroundLifecycle(latestMessage.sessionId);
          }
          if (!isUnscopedError && !isCrossSessionMessage && !isUnscopedPermissionRequest) {
            return;
          }
        }
        if (!latestMessage.sessionId && !isUnscopedError && !isUnscopedPermissionRequest) {
          // Drop unscoped messages to prevent cross-session bleed.
          return;
        }
        // Check if this message is for a new session that we should adopt
        // This handles the case where AI Master creates a session and we need to receive its messages
        // even if the UI hasn't explicitly selected that session yet.
        // When no session is currently active in this view, we accept messages from any session
        // and adopt that session as our current session.
        const shouldAdoptNewSession =
          latestMessage.sessionId &&
          !activeViewSessionId && // No session currently selected in this view
          !currentSessionId; // No session currently being tracked

        // Relaxed check: If we have a currentSessionId but it matches the message's sessionId,
        // we should process it even if activeViewSessionId (selectedSession) is different/null.
        // This happens during the transition from "New Session" (null selectedSession) to real session.
        const isMatchingCurrentSession =
          currentSessionId && latestMessage.sessionId === currentSessionId;

        if (
          latestMessage.sessionId !== activeViewSessionId &&
          !isMatchingCurrentSession &&
          !isCrossSessionMessage &&
          !isUnscopedPermissionRequest &&
          !shouldAdoptNewSession
        ) {
          if (latestMessage.sessionId && lifecycleMessageTypes.has(latestMessage.type)) {
            handleBackgroundLifecycle(latestMessage.sessionId);
          }
          // Message is for a different session, ignore it
          return;
        }

        // If we're adopting a new session, set it as our current session
        // so subsequent messages are accepted
        if (shouldAdoptNewSession) {
          console.log('[INFO] Adopting new session:', latestMessage.sessionId);
          setCurrentSessionId(latestMessage.sessionId ?? null);
        }
      }

      // Create message handler with all required dependencies
      const messageHandler = createMessageHandler({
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
        activeViewSessionId,
        pendingViewSessionRef,
        isSystemSessionChangeRef,
        onReplaceTemporarySession,
        onProjectsUpdated: undefined, // Not passed from parent, optional in handlers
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
        autoReloadOnExternal: false, // Default to false, not passed from parent
        chatMessages,
        loadSessionMessages,
        loadCursorSessionMessages,
        selectedProject,
        autoScrollToBottom,
        scrollContainerRef,
        isNearBottom,
        scrollToBottom,
      } as unknown as import('../../../types/messageHandlers').MessageHandlerDeps);

      // Handle the message
      messageHandler(latestMessage);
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
