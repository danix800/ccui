import { useEffect } from 'react';

import { createMessageHandler } from '../../../handlers/messageHandlers';

import type { MutableRefObject, RefObject } from 'react';

interface Message {
  id?: string;
  type: string;
  sessionId?: string;
  data?: any;
  [key: string]: any;
}

interface Session {
  id: string;
  name?: string;
  projectPath?: string;
  [key: string]: any;
}

interface Project {
  name?: string;
  path?: string;
  [key: string]: any;
}

interface PermissionRequest {
  id: string;
  tool: string;
  status: string;
  [key: string]: any;
}

interface PendingViewSession {
  sessionId?: string;
  [key: string]: any;
}

interface TokenBudget {
  inputTokens?: number;
  outputTokens?: number;
  [key: string]: any;
}

interface UseMessageProcessorProps {
  messages: Message[];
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
  chatMessages: Message[];
  loadSessionMessages: (
    projectName: string,
    sessionId: string,
    loadMore?: boolean,
    provider?: string
  ) => Promise<Message[]>;
  loadCursorSessionMessages: (projectPath: string, sessionId: string) => Promise<Message[]>;
  authenticatedFetch: typeof fetch;
  decodeHtmlEntities: (text: string) => string;
  safeJsonParse: (text: string) => any;
  streamBufferRef: MutableRefObject<string>;
  streamTimerRef: MutableRefObject<NodeJS.Timeout | null>;
  processedMessagesCountRef: MutableRefObject<number>;
  // Setters
  setIsLoading: (loading: boolean) => void;
  setCanAbortSession: (canAbort: boolean) => void;
  setChatMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  setPendingPermissionRequests: React.Dispatch<React.SetStateAction<PermissionRequest[]>>;
  setCurrentSessionId: (sessionId: string | null) => void;
  setIsSystemSessionChange: (isSystem: boolean) => void;
  setTokenBudget: (budget: TokenBudget | null) => void;
  setStreamingMessage: (message: any) => void;
  setStreamingThinking: (thinking: any) => void;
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
      const messageData = latestMessage.data?.message || latestMessage.data;

      // Filter messages by session ID to prevent cross-session interference
      // Skip filtering for global messages that apply to all sessions
      // session-status is included because it's a response to check-session-status request
      const globalMessageTypes = [
        'projects_updated',
        'taskmaster-project-updated',
        'session-created',
        'session-status',
      ];
      const isGlobalMessage = globalMessageTypes.includes(latestMessage.type);
      const lifecycleMessageTypes = new Set([
        'claude-complete',
        'codex-complete',
        'cursor-result',
        'session-aborted',
        'claude-error',
        'cursor-error',
        'codex-error',
      ]);
      // Permission messages should be stored for all sessions so users can see them when switching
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
        setChatMessages: setChatMessages as any,
        setIsLoading,
        setCanAbortSession,
        setPendingPermissionRequests: setPendingPermissionRequests as any,
        setCurrentSessionId,
        setIsSystemSessionChange,
        setTokenBudget,
        setStreamingMessage,
        setStreamingThinking,
        setClaudeStatus,
        setShowPermissionBanner,
        currentSessionId,
        activeViewSessionId,
        pendingViewSessionRef: pendingViewSessionRef as any,
        isSystemSessionChangeRef,
        onReplaceTemporarySession: onReplaceTemporarySession as any,
        onProjectsUpdated: undefined, // Not passed from parent, optional in handlers
        onNavigateToSession,
        onSessionInactive,
        onSessionNotProcessing,
        provider: provider as any,
        authenticatedFetch,
        decodeHtmlEntities,
        safeJsonParse,
        streamBufferRef,
        streamTimerRef,
        isLoading,
        autoReloadOnExternal: false, // Default to false, not passed from parent
        chatMessages: chatMessages as any,
        loadSessionMessages: loadSessionMessages as any,
        loadCursorSessionMessages: loadCursorSessionMessages as any,
        selectedProject,
        autoScrollToBottom,
        scrollContainerRef,
        isNearBottom: isNearBottom as any,
        scrollToBottom,
      });

      // Handle the message
      messageHandler(latestMessage as any);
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
