/**
 * System message handlers
 * Handles system message types (user-message, session-created, token-budget, projects_updated)
 */

import type {
  SystemMessage,
  MessageHandlerDeps,
  ChatMessage,
  PermissionRequest,
  TokenBudget,
} from '../../types/messageHandlers';

export function handleSystemMessages(latestMessage: SystemMessage, deps: MessageHandlerDeps): void {
  switch (latestMessage.type) {
    case 'user-message':
      handleUserMessage(latestMessage, deps);
      break;

    case 'session-created':
      handleSessionCreated(latestMessage, deps);
      break;

    case 'token-budget':
      handleTokenBudget(latestMessage, deps);
      break;

    case 'projects_updated':
      handleProjectsUpdated(latestMessage, deps);
      break;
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

function handleTokenBudget(latestMessage: SystemMessage, deps: MessageHandlerDeps): void {
  const { setTokenBudget } = deps;

  // Use token budget from WebSocket for active sessions
  if (latestMessage.data) {
    setTokenBudget(latestMessage.data as TokenBudget);
  }
}

function handleProjectsUpdated(latestMessage: SystemMessage, deps: MessageHandlerDeps): void {
  const {
    onProjectsUpdated,
    currentSessionId,
    isLoading,
    autoReloadOnExternal,
    chatMessages,
    loadSessionMessages,
    loadCursorSessionMessages,
    selectedProject,
    provider,
    autoScrollToBottom,
    scrollContainerRef,
    isNearBottom,
    scrollToBottom,
  } = deps;

  // Handle external message updates for split view panels
  // Each ChatInterface independently detects changes to its own session
  if (latestMessage.data?.sessionId === currentSessionId) {
    // Mark that this session has changes
    if (onProjectsUpdated) {
      onProjectsUpdated(latestMessage.data);
    }

    // Only reload messages if:
    // 1. We are not loading (to avoid race conditions with ongoing messages)
    // 2. Auto-reload is enabled in user settings
    // 3. This is the current session being viewed
    const sessionId = latestMessage.data?.sessionId;
    if (!isLoading && autoReloadOnExternal && sessionId && currentSessionId === sessionId) {
      // Check if we have new messages by comparing counts
      const currentMessageCount = chatMessages.filter(
        (msg) => msg.type === 'user' || msg.type === 'assistant'
      ).length;

      if (
        latestMessage.data?.messageCount &&
        latestMessage.data.messageCount > currentMessageCount
      ) {
        // We have new messages, reload from the provider
        const reloadMessages = async (): Promise<void> => {
          try {
            if (provider === 'claude' && sessionId && selectedProject) {
              // Pass false for loadMore to reload from the end (latest messages)
              // Pass 'claude' as provider explicitly
              await loadSessionMessages(selectedProject.name, sessionId, false, 'claude');
            } else if (provider === 'cursor' && selectedProject && sessionId) {
              await loadCursorSessionMessages(
                {
                  projectPath: selectedProject.path as string,
                  sessionId,
                },
                true
              );
            }

            // Auto-scroll if enabled and user is near bottom
            if (autoScrollToBottom && scrollContainerRef.current) {
              const shouldAutoScroll = autoScrollToBottom && isNearBottom();
              if (shouldAutoScroll) {
                setTimeout(() => scrollToBottom(), 200);
              }
            }
          } catch (error) {
            console.error('[ChatInterface] Error reloading messages from projects_updated:', error);
          }
        };
        reloadMessages();
      }
    }
  }
}
