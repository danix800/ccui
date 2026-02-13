/**
 * System message handlers
 * Handles system message types not covered by the WsEvent contract:
 * - user-message: User message broadcast from other panels
 * - session-created: New session creation notifications
 *
 * NOTE: token-budget and projects_updated are now handled by contractEventHandler
 */

import type {
  SystemMessage,
  MessageHandlerDeps,
  ChatMessage,
  PermissionRequest,
} from '../../types/messageHandlers';

export function handleSystemMessages(latestMessage: SystemMessage, deps: MessageHandlerDeps): void {
  switch (latestMessage.type) {
    case 'user-message':
      handleUserMessage(latestMessage, deps);
      break;

    case 'session-created':
      handleSessionCreated(latestMessage, deps);
      break;

    default:
      console.warn('[SYSTEM] Unknown system message type:', latestMessage.type);
  }
}

function handleUserMessage(latestMessage: SystemMessage, deps: MessageHandlerDeps): void {
  const { setChatMessages, setIsLoading, setCanAbortSession, activeViewSessionId } = deps;

  // User message broadcast from another panel/window
  // Add to chatMessages if it's for this session
  if (latestMessage.sessionId === activeViewSessionId && latestMessage.content) {
    setChatMessages((prev: ChatMessage[]): ChatMessage[] => {
      // Check if this message already exists (avoid duplicates)
      const exists = prev.some(
        (msg) =>
          msg.type === 'user' &&
          msg.content === latestMessage.content &&
          Math.abs(new Date(msg.timestamp).getTime() - (latestMessage.timestamp || 0)) < 5000
      );
      if (exists) return prev;

      return [
        ...prev,
        {
          type: 'user' as const,
          content: latestMessage.content ?? '',
          timestamp: new Date(latestMessage.timestamp || Date.now()),
        },
      ];
    });

    // Also set loading state for observer panels
    setIsLoading(true);
    setCanAbortSession(true);
  }
}

function handleSessionCreated(latestMessage: SystemMessage, deps: MessageHandlerDeps): void {
  const {
    setCurrentSessionId,
    setIsSystemSessionChange,
    setPendingPermissionRequests,
    currentSessionId,
    pendingViewSessionRef,
    isSystemSessionChangeRef,
    onReplaceTemporarySession,
  } = deps;

  const isTemporarySessionId =
    typeof currentSessionId === 'string' && currentSessionId.startsWith('new-session-');

  // New session created by Claude CLI - we receive the real session ID here
  // Also handle the case where the UI is using a temporary "new-session-*" ID.
  if (latestMessage.sessionId && (!currentSessionId || isTemporarySessionId)) {
    sessionStorage.setItem('pendingSessionId', latestMessage.sessionId);

    if (pendingViewSessionRef.current && !pendingViewSessionRef.current.sessionId) {
      pendingViewSessionRef.current.sessionId = latestMessage.sessionId;
    }

    // Mark as system change to prevent clearing messages when session ID updates
    isSystemSessionChangeRef.current = true;
    setIsSystemSessionChange(true);

    // Immediately update currentSessionId so permission requests can match
    setCurrentSessionId(latestMessage.sessionId);

    // Session Protection: Replace temporary "new-session-*" identifier with real session ID
    if (onReplaceTemporarySession) {
      onReplaceTemporarySession(latestMessage.sessionId);
    }

    // Attach the real session ID to any pending permission requests so they
    // do not disappear during the "new-session -> real-session" transition.
    setPendingPermissionRequests((prev: PermissionRequest[]) =>
      prev.map((req) => (req.sessionId ? req : { ...req, sessionId: latestMessage.sessionId }))
    );

    // URL Redirect: Update the URL to include the new session ID
    // This provides a deep link to the conversation without refreshing the page
    if (deps.onNavigateToSession) {
      // Use replace: true to replace the "new" URL with the actual session URL
      // This prevents the back button from going back to the empty "new session" state
      deps.onNavigateToSession(latestMessage.sessionId);
    }

    // Trigger a project refresh to update the sidebar
    // Delay slightly to ensure URL update happens first
    if (window.refreshProjects) {
      // The backend may not have persisted the new session to disk yet; retry a few times.
      const scheduleRefresh = (delayMs: number) => {
        setTimeout(() => window.refreshProjects?.(), delayMs);
      };
      scheduleRefresh(300);
      scheduleRefresh(1200);
      scheduleRefresh(2500);
    }
  }
}
