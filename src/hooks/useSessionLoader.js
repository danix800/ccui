import { useEffect, useRef } from 'react';

/**
 * Custom hook to handle session loading and switching logic
 * Extracted from ChatInterface.jsx to reduce component complexity
 */
export function useSessionLoader({
  selectedSession,
  selectedProject,
  currentSessionId,
  ws,
  sendMessage,
  loadCursorSessionMessages,
  loadSessionMessages,
  convertSessionMessages,
  resetStreamingState,
  hasInitialLoadRef,
  loadingTargetSessionIdRef,
  isLoadingSessionRef,
  isSystemSessionChangeRef,
  messagesOffsetRef,
  pendingViewSessionRef,
  setChatMessages,
  setSessionMessages,
  setClaudeStatus,
  setCanAbortSession,
  setIsLoading,
  setMessagesOffset,
  setHasMoreMessages,
  setTotalMessages,
  setTokenBudget,
  setCurrentSessionId,
  setIsSystemSessionChange
}) {
  useEffect(() => {
    // Load session messages when session changes
    const loadMessages = async () => {
      if (selectedSession && selectedProject) {
        const provider = localStorage.getItem('selected-provider') || 'claude';

        // Capture the target session ID at the start - this prevents stale updates
        // when user rapidly switches sessions during async API calls
        const targetSessionId = selectedSession.id;
        loadingTargetSessionIdRef.current = targetSessionId;

        // Mark that we're loading a session to prevent multiple scroll triggers
        isLoadingSessionRef.current = true;

        // Only reset state if the session ID actually changed (not initial load)
        const sessionChanged = currentSessionId !== null && currentSessionId !== selectedSession.id;

        // Check if this is the initial load (component mounted with selectedSession already set)
        // In this case, currentSessionId === selectedSession.id because of initial state,
        // but we still need to load messages
        const isInitialLoad = !hasInitialLoadRef.current && currentSessionId === selectedSession.id;

        if (sessionChanged) {
          if (!isSystemSessionChangeRef.current) {
            // Clear any streaming leftovers from the previous session
            resetStreamingState();
            pendingViewSessionRef.current = null;
            setChatMessages([]);
            setSessionMessages([]);
            setClaudeStatus(null);
            setCanAbortSession(false);
          }
          // Reset pagination state when switching sessions
          messagesOffsetRef.current = 0;
          setMessagesOffset(0);
          setHasMoreMessages(false);
          setTotalMessages(0);
          // Reset token budget when switching sessions
          // It will update when user sends a message and receives new budget from WebSocket
          setTokenBudget(null);
          // Reset loading state when switching sessions (unless the new session is processing)
          // The restore effect will set it back to true if needed
          setIsLoading(false);

          // Check if the session is currently processing on the backend
          if (ws && sendMessage) {
            sendMessage({
              type: 'check-session-status',
              sessionId: selectedSession.id,
              provider
            });
          }
        } else if (currentSessionId === null) {
          // Initial load - reset pagination but not token budget
          messagesOffsetRef.current = 0;
          setMessagesOffset(0);
          setHasMoreMessages(false);
          setTotalMessages(0);

          // Check if the session is currently processing on the backend
          if (ws && sendMessage) {
            sendMessage({
              type: 'check-session-status',
              sessionId: selectedSession.id,
              provider
            });
          }
        } else if (!isInitialLoad) {
          // Session ID is the same and not initial load - skip reloading messages
          // This prevents losing pagination state when effect re-runs due to other dependency changes
          isLoadingSessionRef.current = false;
          return;
        }
        // For initial load, continue to load messages below

        // Mark initial load as complete
        hasInitialLoadRef.current = true;

        // For initial load scenario, also check session status and reset pagination
        if (isInitialLoad) {
          messagesOffsetRef.current = 0;
          setMessagesOffset(0);
          setHasMoreMessages(false);
          setTotalMessages(0);

          // Check if the session is currently processing on the backend
          if (ws && sendMessage) {
            sendMessage({
              type: 'check-session-status',
              sessionId: selectedSession.id,
              provider
            });
          }
        }

        if (provider === 'cursor') {
          // For Cursor, set the session ID for resuming
          setCurrentSessionId(selectedSession.id);
          sessionStorage.setItem('cursorSessionId', selectedSession.id);

          // Only load messages from SQLite if this is NOT a system-initiated session change
          // For system-initiated changes, preserve existing messages
          if (!isSystemSessionChangeRef.current) {
            // Load historical messages for Cursor session from SQLite
            const projectPath = selectedProject.fullPath || selectedProject.path;
            const converted = await loadCursorSessionMessages(projectPath, selectedSession.id);

            // Verify we're still loading the same session - prevents stale updates
            // when user rapidly switches between sessions during async load
            if (loadingTargetSessionIdRef.current !== targetSessionId) {
              console.log('[INFO] Session changed during Cursor message load, discarding stale results');
              return;
            }

            setSessionMessages([]);
            setChatMessages(converted);
          } else {
            // Reset both the ref and state after handling system session change
            isSystemSessionChangeRef.current = false;
            setIsSystemSessionChange(false);
          }
        } else {
          // For Claude, load messages normally with pagination
          setCurrentSessionId(selectedSession.id);

          // Only load messages from API if this is a user-initiated session change
          // For system-initiated changes, preserve existing messages and rely on WebSocket
          if (!isSystemSessionChangeRef.current) {
            const messages = await loadSessionMessages(selectedProject.name, selectedSession.id, false, selectedSession.__provider || 'claude');

            // Verify we're still loading the same session - prevents stale updates
            // when user rapidly switches between sessions during async load
            if (loadingTargetSessionIdRef.current !== targetSessionId) {
              console.log('[INFO] Session changed during message load, discarding stale results');
              return;
            }

            setSessionMessages(messages);
            // Directly convert and set chatMessages to ensure they display even when isLoading is true
            // This is necessary because the useEffect that updates chatMessages skips when isLoading=true
            // (to prevent duplicates during streaming), but during initial load we need the messages
            const converted = convertSessionMessages(messages);
            setChatMessages(converted);
            // Scroll will be handled by the main scroll useEffect after messages are rendered
          } else {
            // Reset both the ref and state after handling system session change
            isSystemSessionChangeRef.current = false;
            setIsSystemSessionChange(false);
          }
        }
      } else {
        // New session view (no selected session)
        // Two scenarios:
        // 1. User explicitly navigated to create a new session (should clear UI and reset currentSessionId)
        // 2. A new session was just created via session-created message (should preserve messages)
        //
        // We distinguish these by checking isSystemSessionChangeRef (not state):
        // - If ref is true, preserve everything (session-created just fired)
        // - If ref is false AND currentSessionId has a value, user navigated away
        // Using ref instead of state prevents race condition where state change
        // triggers useEffect re-run that clears messages prematurely

        if (!isSystemSessionChangeRef.current && currentSessionId) {
          // User explicitly navigated away from an existing session to create a new one
          // Reset everything including currentSessionId
          resetStreamingState();
          pendingViewSessionRef.current = null;
          setChatMessages([]);
          setSessionMessages([]);
          setClaudeStatus(null);
          setCanAbortSession(false);
          setIsLoading(false);
          setCurrentSessionId(null);
          sessionStorage.removeItem('cursorSessionId');
          messagesOffsetRef.current = 0;
          setMessagesOffset(0);
          setHasMoreMessages(false);
          setTotalMessages(0);
          setTokenBudget(null);
        } else if (!currentSessionId) {
          // No existing session - fresh new session view
          if (!isSystemSessionChangeRef.current) {
            resetStreamingState();
            pendingViewSessionRef.current = null;
            setChatMessages([]);
            setSessionMessages([]);
            setClaudeStatus(null);
            setCanAbortSession(false);
            setIsLoading(false);
          }
          sessionStorage.removeItem('cursorSessionId');
          messagesOffsetRef.current = 0;
          setMessagesOffset(0);
          setHasMoreMessages(false);
          setTotalMessages(0);
          setTokenBudget(null);
        }
        // Note: When isSystemSessionChangeRef is true AND currentSessionId has a value,
        // we preserve everything because session-created just set currentSessionId
        // and messages should remain visible until sidebar refreshes
        if (isSystemSessionChangeRef.current) {
          // Reset both the ref and state after handling system session change
          isSystemSessionChangeRef.current = false;
          setIsSystemSessionChange(false);
        }
      }

      // Mark loading as complete after messages are set
      // Use setTimeout to ensure state updates and DOM rendering are complete
      setTimeout(() => {
        isLoadingSessionRef.current = false;
      }, 250);
    };

    loadMessages();
  // Note: isSystemSessionChange removed from deps - we use isSystemSessionChangeRef instead
  // to prevent re-runs when the state changes, which could cause message clearing race conditions
  }, [selectedSession, selectedProject, loadCursorSessionMessages, resetStreamingState]);
}

// Constants
const MESSAGES_PER_PAGE = 100;

/**
 * Custom hook to handle external message updates
 * Extracted from ChatInterface.jsx to reduce component complexity
 */
export function useExternalMessageUpdates({
  externalMessageUpdate,
  selectedSession,
  selectedProject,
  loadCursorSessionMessages,
  loadSessionMessages,
  convertSessionMessages,
  loadingTargetSessionIdRef,
  messagesOffsetRef,
  autoScrollToBottom,
  isNearBottom,
  scrollToBottom,
  setChatMessages,
  setSessionMessages
}) {
  useEffect(() => {
    if (externalMessageUpdate > 0 && selectedSession && selectedProject) {
      const reloadExternalMessages = async () => {
        // Capture target session ID to prevent stale updates
        const targetSessionId = selectedSession.id;

        try {
          const provider = localStorage.getItem('selected-provider') || 'claude';

          if (provider === 'cursor') {
            // Reload Cursor messages from SQLite
            const projectPath = selectedProject.fullPath || selectedProject.path;
            const converted = await loadCursorSessionMessages(projectPath, selectedSession.id);

            // Verify session hasn't changed during async load
            if (loadingTargetSessionIdRef.current !== targetSessionId && loadingTargetSessionIdRef.current !== null) {
              console.log('[INFO] Session changed during external Cursor message reload, discarding stale results');
              return;
            }

            setSessionMessages([]);
            setChatMessages(converted);
          } else {
            // For Claude/Codex, check if user has loaded more messages via pagination
            const currentOffset = messagesOffsetRef.current;

            if (currentOffset > MESSAGES_PER_PAGE) {
              // User has loaded older messages - skip the reload to preserve their loaded history
              // This prevents losing all the messages they've scrolled through
              // The new messages will be loaded when they scroll back to bottom or reload the session
              console.log('[INFO] Skipping external message reload to preserve pagination state');
            } else {
              // User hasn't paginated - safe to reload normally
              const messages = await loadSessionMessages(selectedProject.name, selectedSession.id, false, selectedSession.__provider || 'claude');

              // Verify session hasn't changed during async load
              if (loadingTargetSessionIdRef.current !== targetSessionId && loadingTargetSessionIdRef.current !== null) {
                console.log('[INFO] Session changed during external message reload, discarding stale results');
                return;
              }

              setSessionMessages(messages);
              const converted = convertSessionMessages(messages);
              setChatMessages(converted);
            }

            // Smart scroll behavior: only auto-scroll if user is near bottom
            const shouldAutoScroll = autoScrollToBottom && isNearBottom();
            if (shouldAutoScroll) {
              setTimeout(() => scrollToBottom(), 200);
            }
            // If user scrolled up, preserve their position (they're reading history)
          }
        } catch (error) {
          console.error('[ERROR] Failed to reload external messages:', error);
        }
      };

      reloadExternalMessages();
    }
  }, [externalMessageUpdate, selectedSession, selectedProject, loadCursorSessionMessages, loadSessionMessages, convertSessionMessages, loadingTargetSessionIdRef, messagesOffsetRef, autoScrollToBottom, isNearBottom, scrollToBottom, setChatMessages, setSessionMessages]);
}