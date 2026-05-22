import { useEffect, useRef } from 'react';

import { createLogger } from '@/utils/logger';
import { filterActiveBranch, type RawMessage } from '@/utils/messageConverter';
import { SessionStatusChecker } from '@/utils/SessionStatusChecker';

import type { PendingViewSession, TokenBudget } from '@/features/chat/types';
import type { StatusWebSocket } from '@/utils/SessionStatusChecker';
import type { WsCommand, ProjectViewModel, SessionListItem } from '@shared/models';
import type { MutableRefObject } from 'react';

const log = createLogger('useSessionLoader');

const MESSAGES_PER_PAGE = 100;

interface PaginationManagerProps {
  messagesOffsetRef: MutableRefObject<number>;
  setMessagesOffset: (offset: number) => void;
  setHasMoreMessages: (hasMore: boolean) => void;
  setTotalMessages: (total: number) => void;
}

interface PaginationManager {
  MESSAGES_PER_PAGE: number;
  resetPagination: () => void;
  shouldPreservePagination: () => boolean;
  getCurrentOffset: () => number;
}

interface SessionChangeDetectorProps {
  selectedSession: SessionListItem | null;
  currentSessionId: string | null;
  hasInitialLoadRef: MutableRefObject<boolean>;
  isSystemSessionChangeRef: MutableRefObject<boolean>;
}

interface SessionChangeInfo {
  type: string;
  sessionChanged: boolean;
  isInitialLoad: boolean;
  isFirstLoad?: boolean;
  shouldLoadMessages: boolean;
}

interface SessionChangeDetector {
  getSessionChangeInfo: () => SessionChangeInfo;
  markInitialLoadComplete: () => void;
  resetSystemSessionChange: (setIsSystemSessionChange: (value: boolean) => void) => void;
}

/**
 * Pagination utilities - inlined from useMessagePagination
 * Creates pagination helper functions for message loading
 */
function createPaginationManager({
  messagesOffsetRef,
  setMessagesOffset,
  setHasMoreMessages,
  setTotalMessages,
}: PaginationManagerProps): PaginationManager {
  const resetPagination = () => {
    messagesOffsetRef.current = 0;
    setMessagesOffset(0);
    setHasMoreMessages(false);
    setTotalMessages(0);
  };

  const shouldPreservePagination = () => {
    const currentOffset = messagesOffsetRef.current;
    return currentOffset > MESSAGES_PER_PAGE;
  };

  const getCurrentOffset = () => {
    return messagesOffsetRef.current;
  };

  return {
    MESSAGES_PER_PAGE,
    resetPagination,
    shouldPreservePagination,
    getCurrentOffset,
  };
}

/**
 * SessionListItem change detection utilities - inlined from useSessionChangeDetector
 * Creates helpers to detect and categorize session changes
 */
function createSessionChangeDetector({
  selectedSession,
  currentSessionId,
  hasInitialLoadRef,
  isSystemSessionChangeRef,
}: SessionChangeDetectorProps): SessionChangeDetector {
  const getSessionChangeInfo = (): SessionChangeInfo => {
    if (!selectedSession) {
      return {
        type: 'new_session',
        sessionChanged: false,
        isInitialLoad: false,
        shouldLoadMessages: !isSystemSessionChangeRef.current && !!currentSessionId,
      };
    }

    // Check if this is the initial load (component mounted with selectedSession already set)
    // In this case, currentSessionId === selectedSession.id because of initial state,
    // but we still need to load messages
    const isInitialLoad = !hasInitialLoadRef.current && currentSessionId === selectedSession.id;

    // Only reset state if the session ID actually changed (not initial load)
    const sessionChanged = currentSessionId !== null && currentSessionId !== selectedSession.id;

    const isFirstLoad = currentSessionId === null;

    return {
      type: sessionChanged
        ? 'session_changed'
        : isFirstLoad
          ? 'first_load'
          : isInitialLoad
            ? 'initial_load'
            : 'same_session',
      sessionChanged,
      isInitialLoad,
      isFirstLoad,
      shouldLoadMessages: sessionChanged || isFirstLoad || isInitialLoad,
    };
  };

  const markInitialLoadComplete = () => {
    hasInitialLoadRef.current = true;
  };

  const resetSystemSessionChange = (setIsSystemSessionChange: (value: boolean) => void) => {
    isSystemSessionChangeRef.current = false;
    setIsSystemSessionChange(false);
  };

  return {
    getSessionChangeInfo,
    markInitialLoadComplete,
    resetSystemSessionChange,
  };
}

interface UseSessionLoaderProps<TChatMessage> {
  selectedSession: SessionListItem | null;
  selectedProject: ProjectViewModel | null;
  currentSessionId: string | null;
  ws: WebSocket | null;
  sendMessage: (message: WsCommand) => void;
  loadCursorSessionMessages: (
    projectPath: string,
    sessionId: string | null | undefined
  ) => Promise<TChatMessage[]>;
  loadSessionMessages: (
    projectName: string,
    sessionId: string | null | undefined,
    loadMore?: boolean,
    provider?: string
  ) => Promise<RawMessage[]>;
  convertSessionMessages: (messages: RawMessage[], allMessages?: RawMessage[]) => TChatMessage[];
  resetStreamingState: () => void;
  hasInitialLoadRef: MutableRefObject<boolean>;
  loadingTargetSessionIdRef: MutableRefObject<string | null | undefined>;
  isLoadingSessionRef: MutableRefObject<boolean>;
  isSystemSessionChangeRef: MutableRefObject<boolean>;
  messagesOffsetRef: MutableRefObject<number>;
  pendingViewSessionRef: MutableRefObject<PendingViewSession | null>;
  setChatMessages: React.Dispatch<React.SetStateAction<TChatMessage[]>>;
  setSessionMessages: React.Dispatch<React.SetStateAction<RawMessage[]>>;
  setClaudeStatus: (status: string | null) => void;
  setCanAbortSession: (canAbort: boolean) => void;
  setIsLoading: (loading: boolean) => void;
  setMessagesOffset: (offset: number) => void;
  setHasMoreMessages: (hasMore: boolean) => void;
  setTotalMessages: (total: number) => void;
  setTokenBudget: (budget: TokenBudget) => void;
  setCurrentSessionId: React.Dispatch<React.SetStateAction<string | null>>;
  setIsSystemSessionChange: (isSystem: boolean) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  setPendingPermissionRequests: React.Dispatch<React.SetStateAction<any[]>>;
  setIsCompacting: React.Dispatch<React.SetStateAction<boolean>>;
  setPermissionMode: React.Dispatch<React.SetStateAction<string>>;
  setShowRewindSelector: React.Dispatch<React.SetStateAction<boolean>>;
}

/**
 * Custom hook to handle session loading and switching logic
 * Extracted from ChatInterface.jsx to reduce component complexity
 */
export function useSessionLoader<TChatMessage>({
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
  setIsSystemSessionChange,
  setPendingPermissionRequests,
  setIsCompacting,
  setPermissionMode,
  setShowRewindSelector,
}: UseSessionLoaderProps<TChatMessage>): void {
  const currentSessionIdRef = useRef<string | null>(currentSessionId);
  useEffect(() => {
    currentSessionIdRef.current = currentSessionId;
  }, [currentSessionId]);

  useEffect(() => {
    // Initialize session change detector (inlined from useSessionChangeDetector)
    const sessionChangeDetector = createSessionChangeDetector({
      selectedSession,
      currentSessionId: currentSessionIdRef.current,
      hasInitialLoadRef,
      isSystemSessionChangeRef,
    });

    // Initialize pagination manager (inlined from useMessagePagination)
    const paginationManager = createPaginationManager({
      messagesOffsetRef,
      setMessagesOffset,
      setHasMoreMessages,
      setTotalMessages,
    });

    // Load session messages when session changes
    const loadMessages = async () => {
      if (selectedSession && selectedProject) {
        const provider = SessionStatusChecker.getProvider();

        // Capture the target session ID at the start
        const targetSessionId = selectedSession.id;

        // Skip loading for pending view sessions (just created via first message send).
        // The user message is already in chatMessages from useMessageSubmit, and loading
        // from the API with a temp `app-` ID would return empty results and overwrite it.
        if (
          pendingViewSessionRef.current &&
          pendingViewSessionRef.current.sessionId === targetSessionId
        ) {
          setCurrentSessionId(targetSessionId);
          loadingTargetSessionIdRef.current = targetSessionId;
          isLoadingSessionRef.current = false;
          return;
        }

        // Check if we're already handling this session ID internally
        const isInternalSameSession = loadingTargetSessionIdRef.current === targetSessionId;

        // Update ref to current target
        loadingTargetSessionIdRef.current = targetSessionId;

        // Mark that we're loading a session to prevent multiple scroll triggers
        isLoadingSessionRef.current = true;

        // Get session change information
        const changeInfo = sessionChangeDetector.getSessionChangeInfo();
        const {
          sessionChanged: sessionChangedFromDetector,
          isInitialLoad,
          isFirstLoad,
          shouldLoadMessages: shouldLoadMessagesFromDetector,
        } = changeInfo;
        let sessionChanged = sessionChangedFromDetector;
        let shouldLoadMessages = shouldLoadMessagesFromDetector;

        // Override sessionChanged if we know we are internally stable on this session
        // This blocks the "phantom" change that clears messages
        if (isInternalSameSession && sessionChanged) {
          sessionChanged = false;
          shouldLoadMessages = false;
        }

        if (sessionChanged) {
          if (!isSystemSessionChangeRef.current) {
            // Clear any streaming leftovers from the previous session
            resetStreamingState();
            pendingViewSessionRef.current = null;
            setChatMessages((prev) => (prev.length === 0 ? prev : []));
            setSessionMessages((prev) => (prev.length === 0 ? prev : []));
            setClaudeStatus(null);
            setCanAbortSession(false);
            // Reset loading state when switching sessions (unless the new session is processing)
            // The restore effect will set it back to true if needed
            setIsLoading(false);
            // NOTE: pendingPermissionRequests is intentionally NOT cleared here.
            // Requests are scoped by sessionId — MessageComponent and usePermissions
            // filter by the viewed session, so other sessions' pending prompts must
            // survive across session switches.
            setIsCompacting(false);
            setPermissionMode('default');
            setShowRewindSelector(false);
          }
          // Reset pagination state when switching sessions
          paginationManager.resetPagination();
          // Reset token budget when switching sessions
          // It will update when user sends a message and receives new budget from WebSocket
          setTokenBudget(null);

          // Check if the session is currently processing on the backend
          SessionStatusChecker.checkSessionStatus(
            ws ? ({} as StatusWebSocket) : null,
            sendMessage,
            selectedSession.id,
            provider
          );
        } else if (isFirstLoad) {
          // Initial load - reset pagination but not token budget
          paginationManager.resetPagination();

          // Check if the session is currently processing on the backend
          SessionStatusChecker.checkSessionStatus(
            ws ? ({} as StatusWebSocket) : null,
            sendMessage,
            selectedSession.id,
            provider
          );
        } else if (!shouldLoadMessages) {
          // SessionListItem ID is the same and not initial load - skip reloading messages
          // This prevents losing pagination state when effect re-runs due to other dependency changes
          isLoadingSessionRef.current = false;
          return;
        }
        // For initial load, continue to load messages below

        // Mark initial load as complete
        sessionChangeDetector.markInitialLoadComplete();

        // For initial load scenario, also check session status and reset pagination
        if (isInitialLoad) {
          paginationManager.resetPagination();

          // Check if the session is currently processing on the backend
          SessionStatusChecker.checkSessionStatus(
            ws ? ({} as StatusWebSocket) : null,
            sendMessage,
            selectedSession.id,
            provider
          );
        }

        await handleProviderSpecificLoading(
          provider,
          selectedSession,
          selectedProject,
          targetSessionId
        );
      } else {
        await handleNewSessionView();
      }

      // Mark loading as complete after messages are set
      // Use setTimeout to ensure state updates and DOM rendering are complete
      setTimeout(() => {
        isLoadingSessionRef.current = false;
      }, 250);
    };

    const handleProviderSpecificLoading = async (
      provider: string,
      selectedSession: SessionListItem,
      selectedProject: ProjectViewModel,
      targetSessionId: string | null | undefined
    ) => {
      if (provider === 'cursor') {
        // For Cursor, set the session ID for resuming
        setCurrentSessionId(selectedSession.id);
        SessionStatusChecker.setCursorSessionId(selectedSession.id || '');

        // Only load messages from SQLite if this is NOT a system-initiated session change
        // For system-initiated changes, preserve existing messages
        if (!isSystemSessionChangeRef.current) {
          // Load historical messages for Cursor session from SQLite
          const projectPath = selectedProject.path;
          const converted = await loadCursorSessionMessages(projectPath, selectedSession.id);

          // Verify we're still loading the same session - prevents stale updates
          // when user rapidly switches between sessions during async load
          if (loadingTargetSessionIdRef.current !== targetSessionId) {
            log.info('session changed during Cursor message load, discarding stale results');
            return;
          }

          setSessionMessages((prev) => (prev.length === 0 ? prev : []));
          setChatMessages(converted);
        } else {
          // Reset both the ref and state after handling system session change
          sessionChangeDetector.resetSystemSessionChange(setIsSystemSessionChange);
        }
      } else {
        // For Claude, load messages normally with pagination
        setCurrentSessionId(selectedSession.id);

        // Only load messages from API if this is a user-initiated session change
        // For system-initiated changes, preserve existing messages and rely on WebSocket
        if (!isSystemSessionChangeRef.current) {
          const messages = await loadSessionMessages(
            selectedProject.path,
            selectedSession.id,
            false,
            selectedSession.provider || 'claude'
          );

          // Verify we're still loading the same session - prevents stale updates
          // when user rapidly switches between sessions during async load
          if (loadingTargetSessionIdRef.current !== targetSessionId) {
            log.info('session changed during message load, discarding stale results');
            return;
          }

          setSessionMessages(messages);
          // Directly convert and set chatMessages to ensure they display even when isLoading is true
          // This is necessary because the useEffect that updates chatMessages skips when isLoading=true
          // (to prevent duplicates during streaming), but during initial load we need the messages
          const converted = convertSessionMessages(filterActiveBranch(messages), messages);
          setChatMessages(converted);
          // Scroll will be handled by the main scroll useEffect after messages are rendered
        } else {
          // Reset both the ref and state after handling system session change
          sessionChangeDetector.resetSystemSessionChange(setIsSystemSessionChange);
        }
      }
    };

    const handleNewSessionView = async () => {
      // New session view (no selected session)
      // Two scenarios:
      // 1. User explicitly navigated to create a new session (should clear UI and reset currentSessionId)
      // 2. A new session was just created via first message send (should preserve messages & loading)
      //
      // We distinguish these by checking isSystemSessionChangeRef (not state) and
      // pendingViewSessionRef (set by useMessageSubmit before navigation):
      // - If ref is true, preserve everything (session-created just fired)
      // - If pendingViewSession exists, a message was just submitted — preserve loading state
      // - If ref is false AND currentSessionId has a value, user navigated away
      // Using ref instead of state prevents race condition where state change
      // triggers useEffect re-run that clears messages prematurely

      // If a message was just submitted and we're waiting for the session to be created,
      // skip resetting state entirely. useURLManagement will set selectedSession shortly,
      // and the pendingViewSession early-return above will handle it.
      if (pendingViewSessionRef.current) {
        return;
      }

      if (!isSystemSessionChangeRef.current && currentSessionIdRef.current) {
        // User explicitly navigated away from an existing session to create a new one
        // Reset everything including currentSessionId
        resetStreamingState();
        pendingViewSessionRef.current = null;
        setChatMessages((prev) => (prev.length === 0 ? prev : []));
        setSessionMessages((prev) => (prev.length === 0 ? prev : []));
        setClaudeStatus(null);
        setCanAbortSession(false);
        setIsLoading(false);
        setCurrentSessionId(null);
        SessionStatusChecker.removeCursorSessionId();
        paginationManager.resetPagination();
        setTokenBudget(null);
      } else if (!currentSessionIdRef.current) {
        // No existing session - fresh new session view
        if (!isSystemSessionChangeRef.current) {
          resetStreamingState();
          pendingViewSessionRef.current = null;
          setChatMessages((prev) => (prev.length === 0 ? prev : []));
          setSessionMessages((prev) => (prev.length === 0 ? prev : []));
          setClaudeStatus(null);
          setCanAbortSession(false);
          setIsLoading(false);
        }
        SessionStatusChecker.removeCursorSessionId();
        paginationManager.resetPagination();
        setTokenBudget(null);
      }
      // Note: When isSystemSessionChangeRef is true AND currentSessionId has a value,
      // we preserve everything because session-created just set currentSessionId
      // and messages should remain visible until sidebar refreshes
      if (isSystemSessionChangeRef.current) {
        // Reset both the ref and state after handling system session change
        sessionChangeDetector.resetSystemSessionChange(setIsSystemSessionChange);
      }
    };

    loadMessages();
    // Note: isSystemSessionChange removed from deps - we use isSystemSessionChangeRef instead
    // to prevent re-runs when the state changes, which could cause message clearing race conditions
  }, [
    convertSessionMessages,
    currentSessionIdRef,
    hasInitialLoadRef,
    isLoadingSessionRef,
    isSystemSessionChangeRef,
    loadCursorSessionMessages,
    loadSessionMessages,
    loadingTargetSessionIdRef,
    messagesOffsetRef,
    pendingViewSessionRef,
    resetStreamingState,
    selectedProject,
    selectedSession,
    sendMessage,
    setCanAbortSession,
    setChatMessages,
    setClaudeStatus,
    setCurrentSessionId,
    setHasMoreMessages,
    setIsCompacting,
    setIsLoading,
    setIsSystemSessionChange,
    setMessagesOffset,
    setPendingPermissionRequests,
    setPermissionMode,
    setSessionMessages,
    setShowRewindSelector,
    setTokenBudget,
    setTotalMessages,
    ws,
  ]);
}

interface UseExternalMessageUpdatesProps<TChatMessage> {
  externalMessageUpdate: number;
  selectedSession: SessionListItem | null;
  selectedProject: ProjectViewModel | null;
  loadCursorSessionMessages: (
    projectPath: string,
    sessionId: string | null | undefined
  ) => Promise<TChatMessage[]>;
  loadSessionMessages: (
    projectName: string,
    sessionId: string | null | undefined,
    loadMore?: boolean,
    provider?: string
  ) => Promise<RawMessage[]>;
  convertSessionMessages: (messages: RawMessage[], allMessages?: RawMessage[]) => TChatMessage[];
  loadingTargetSessionIdRef: MutableRefObject<string | null>;
  messagesOffsetRef: MutableRefObject<number>;
  autoScrollToBottom: boolean;
  isNearBottom: () => boolean;
  scrollToBottom: () => void;
  setChatMessages: React.Dispatch<React.SetStateAction<TChatMessage[]>>;
  setSessionMessages: React.Dispatch<React.SetStateAction<RawMessage[]>>;
  /** Optional callback to merge child data from previous messages into reloaded messages */
  mergeWithPreviousMessages?: (
    newMessages: TChatMessage[],
    prevMessages: TChatMessage[]
  ) => TChatMessage[];
  /** When true, skip external message reloads (e.g. during a rewind) */
  skipReloadRef?: MutableRefObject<boolean>;
}

/**
 * Custom hook to handle external message updates
 * Extracted from ChatInterface.jsx to reduce component complexity
 */
export function useExternalMessageUpdates<TChatMessage>({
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
  setSessionMessages,
  mergeWithPreviousMessages,
  skipReloadRef,
}: UseExternalMessageUpdatesProps<TChatMessage>): void {
  useEffect(() => {
    if (externalMessageUpdate > 0 && selectedSession && selectedProject) {
      // Skip reload during rewind to prevent overwriting truncated state
      if (skipReloadRef?.current) return;

      const reloadExternalMessages = async () => {
        // Capture target session ID to prevent stale updates
        const targetSessionId = selectedSession.id;

        try {
          const provider = SessionStatusChecker.getProvider();

          if (provider === 'cursor') {
            // Reload Cursor messages from SQLite
            const projectPath = selectedProject.path;
            const converted = await loadCursorSessionMessages(projectPath, selectedSession.id);

            // Verify session hasn't changed during async load
            if (
              loadingTargetSessionIdRef.current !== targetSessionId &&
              loadingTargetSessionIdRef.current !== null
            ) {
              log.info(
                'session changed during external Cursor message reload, discarding stale results'
              );
              return;
            }

            setSessionMessages([]);
            setChatMessages((prev) =>
              mergeWithPreviousMessages ? mergeWithPreviousMessages(converted, prev) : converted
            );
          } else {
            // Initialize pagination manager for this hook (inlined from useMessagePagination)
            const paginationManager = createPaginationManager({
              messagesOffsetRef,
              setMessagesOffset: () => {}, // Not needed for external updates
              setHasMoreMessages: () => {}, // Not needed for external updates
              setTotalMessages: () => {}, // Not needed for external updates
            });

            {
              const preservePagination = paginationManager.shouldPreservePagination();
              // Always reload from disk so sessionMessages (and thus
              // convertedMessages / Outline List) stays up to date.
              const messages = await loadSessionMessages(
                selectedProject.name,
                selectedSession.id,
                false,
                selectedSession.provider || 'claude'
              );

              // Verify session hasn't changed during async load
              if (
                loadingTargetSessionIdRef.current !== targetSessionId &&
                loadingTargetSessionIdRef.current !== null
              ) {
                log.info(
                  'session changed during external message reload, discarding stale results'
                );
                return;
              }

              // Always update sessionMessages so convertedMessages recalculates
              // (Outline List depends on this).
              setSessionMessages(messages);

              if (preservePagination) {
                // User has loaded older messages — skip setChatMessages to
                // preserve their scroll position / loaded history.
              } else {
                // User hasn't paginated — safe to update chatMessages too.
                const converted = convertSessionMessages(filterActiveBranch(messages), messages);
                setChatMessages((prev) =>
                  mergeWithPreviousMessages ? mergeWithPreviousMessages(converted, prev) : converted
                );
              }
            }

            // Smart scroll behavior: only auto-scroll if user is near bottom
            const shouldAutoScroll = autoScrollToBottom && isNearBottom();
            if (shouldAutoScroll) {
              setTimeout(() => scrollToBottom(), 200);
            }
            // If user scrolled up, preserve their position (they're reading history)
          }
        } catch (_error) {
          log.error('failed to reload external messages', { err: _error });
        }
      };

      reloadExternalMessages();
    }
  }, [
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
    setSessionMessages,
    mergeWithPreviousMessages,
    skipReloadRef,
  ]);
}
