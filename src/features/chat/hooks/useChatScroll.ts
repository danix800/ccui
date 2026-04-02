import { useCallback, useRef, useEffect } from 'react';

import type { ProjectViewModel, SessionListItem } from '@shared/models';
import type { RefObject } from 'react';
import type { VirtuosoHandle } from 'react-virtuoso';

interface Message {
  id?: string | number;
  type?: string;
  role?: string;
  content?: unknown;
  timestamp?: string | number | Date;
  message?: {
    role?: string;
    content?: unknown;
  };
}

interface LoadSessionMessagesFunction {
  (
    projectName: string,
    sessionId: string | null | undefined,
    loadMore: boolean,
    provider: string
  ): Promise<Message[]>;
}

interface SetSessionMessagesFunction {
  (updater: (prev: Message[]) => Message[]): void;
}

interface SetIsUserScrolledUpFunction {
  (value: boolean): void;
}

interface SetIsAtTopFunction {
  (value: boolean): void;
}

interface ChatScrollParams {
  hasMoreMessages: boolean;
  isLoadingMoreMessages: boolean;
  selectedSession: SessionListItem | null;
  selectedProject: ProjectViewModel | null;
  loadSessionMessages: LoadSessionMessagesFunction;
  setSessionMessages: SetSessionMessagesFunction;
  setIsUserScrolledUp: SetIsUserScrolledUpFunction;
  setIsAtTop?: SetIsAtTopFunction;
  chatMessages: Message[];
  autoScrollToBottom: boolean;
  isUserScrolledUp: boolean;
  isLoadingSessionRef?: RefObject<boolean>;
  onNavigatingLoadingChange?: (loading: boolean) => void;
  onVisibleMessageIdsChange?: (messageIds: Set<string>) => void;
}

interface TextareaEffectsParams {
  textareaRef: RefObject<HTMLTextAreaElement>;
  input: string;
  setIsTextareaExpanded: (value: boolean) => void;
}

/**
 * Consolidated hook for managing scroll behavior in chat interface.
 *
 * After virtuoso migration, most scroll logic is handled by <Virtuoso> props:
 * - followOutput: auto-scroll to bottom on new messages
 * - atBottomStateChange: track if user scrolled up
 * - atTopStateChange: track if at top
 * - rangeChanged: track visible message indices
 * - alignToBottom + initialTopMostItemIndex: initial scroll position
 *
 * This hook now primarily manages:
 * - scrollContainerRef (still used by some external hooks)
 * - isNavigatingRef (prevents followOutput during programmatic navigation)
 * - scrollToMessage (outline navigation via virtuosoRef.scrollToIndex)
 * - navigateUserMessages (Cmd+K/J via index-based lookup + scrollToIndex)
 * - loadOlderMessages (retained for edge cases)
 */
export function useChatScroll({
  hasMoreMessages,
  isLoadingMoreMessages,
  selectedSession,
  selectedProject,
  loadSessionMessages,
  setSessionMessages,
  setIsUserScrolledUp: _setIsUserScrolledUp,
  setIsAtTop: _setIsAtTop,
  chatMessages,
  autoScrollToBottom: _autoScrollToBottom,
  isUserScrolledUp: _isUserScrolledUp,
  isLoadingSessionRef: _isLoadingSessionRef,
  onNavigatingLoadingChange,
  onVisibleMessageIdsChange: _onVisibleMessageIdsChange,
}: ChatScrollParams) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isLoadingMoreRef = useRef<boolean>(false);
  const isNavigatingRef = useRef<boolean>(false);
  const currentUserMessageIndexRef = useRef<number>(-1);
  const loadingTargetSessionIdRef = useRef<string | null>(null);
  const virtuosoRef = useRef<VirtuosoHandle>(null);

  // Reset user message navigation index when session changes
  useEffect(() => {
    currentUserMessageIndexRef.current = -1;
  }, [selectedSession?.id]);

  // scrollToBottom and scrollToTop now use virtuosoRef
  const scrollToBottom = useCallback((smooth?: boolean) => {
    if (virtuosoRef.current) {
      virtuosoRef.current.scrollToIndex({
        index: 'LAST',
        behavior: smooth ? 'smooth' : 'auto',
      });
    }
  }, []);

  const scrollToTop = useCallback((smooth?: boolean) => {
    if (virtuosoRef.current) {
      virtuosoRef.current.scrollToIndex({
        index: 0,
        behavior: smooth ? 'smooth' : 'auto',
      });
    }
  }, []);

  // Kept for backward compatibility with external hooks that call isNearBottom()
  const isNearBottom = useCallback(() => {
    if (!scrollContainerRef.current) return false;
    const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
    return scrollHeight - scrollTop - clientHeight < 50;
  }, []);

  const isNearTop = useCallback(() => {
    if (!scrollContainerRef.current) return false;
    return scrollContainerRef.current.scrollTop < 50;
  }, []);

  const loadOlderMessages = useCallback(
    async (container: HTMLDivElement): Promise<boolean> => {
      if (!container || isLoadingMoreRef.current || isLoadingMoreMessages) return false;
      if (!hasMoreMessages || !selectedSession || !selectedProject) return false;

      const sessionProvider = selectedSession.provider || 'claude';
      if (sessionProvider === 'cursor') return false;

      const targetSessionId = selectedSession.id;

      isLoadingMoreRef.current = true;

      try {
        const moreMessages = await loadSessionMessages(
          selectedProject.name,
          selectedSession.id,
          true,
          sessionProvider
        );

        if (
          loadingTargetSessionIdRef.current !== null &&
          loadingTargetSessionIdRef.current !== targetSessionId
        ) {
          return false;
        }

        if (moreMessages.length > 0) {
          setSessionMessages((prev) => {
            const existingIds = new Set(
              prev.map((m) => m.id).filter((id): id is string | number => id != null)
            );
            const unique = moreMessages.filter((m) => !m.id || !existingIds.has(m.id));
            return [...unique, ...prev];
          });
        }
        return moreMessages.length > 0;
      } finally {
        isLoadingMoreRef.current = false;
      }
    },
    [
      hasMoreMessages,
      isLoadingMoreMessages,
      selectedSession,
      selectedProject,
      loadSessionMessages,
      setSessionMessages,
    ]
  );

  // Navigate through user messages (Cmd+K for backward, Cmd+J for forward)
  // Uses index-based lookup in chatMessages array instead of DOM queries
  const navigateUserMessages = useCallback(
    (direction: 'backward' | 'forward' = 'backward') => {
      if (!virtuosoRef.current) return;

      // Build list of user message indices from the data array
      const userIndices: number[] = [];
      for (let i = 0; i < chatMessages.length; i++) {
        const msg = chatMessages[i];
        if (msg.type === 'user' || msg.role === 'user' || msg.message?.role === 'user') {
          userIndices.push(i);
        }
      }
      if (userIndices.length === 0) return;

      const currentIndex = currentUserMessageIndexRef.current;

      let newUserIdx: number;
      if (currentIndex === -1) {
        // First navigation — start from most recent (backward) or first (forward)
        newUserIdx = direction === 'backward' ? userIndices.length - 1 : 0;
      } else {
        if (direction === 'backward') {
          newUserIdx = Math.max(0, currentIndex - 1);
        } else {
          newUserIdx = Math.min(userIndices.length - 1, currentIndex + 1);
        }
      }

      currentUserMessageIndexRef.current = newUserIdx;
      const targetDataIndex = userIndices[newUserIdx];

      isNavigatingRef.current = true;
      virtuosoRef.current.scrollToIndex({
        index: targetDataIndex,
        align: 'start',
        behavior: 'smooth',
      });
      setTimeout(() => {
        isNavigatingRef.current = false;
      }, 500);
    },
    [chatMessages]
  );

  /* VIRTUOSO_MIGRATION: handleScroll is no longer needed for scroll detection.
   * Virtuoso's atBottomStateChange, atTopStateChange, and rangeChanged callbacks
   * handle these responsibilities. Keeping a minimal version for backward compat. */
  const handleScroll = useCallback(() => {
    // No-op: scroll detection now handled by Virtuoso callbacks
  }, []);

  // Global keyboard shortcuts to navigate user messages
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        navigateUserMessages('backward');
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'j') {
        e.preventDefault();
        navigateUserMessages('forward');
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [navigateUserMessages]);

  // scrollToMessage: uses virtuoso scrollToIndex for outline navigation.
  // When messageIndex is provided (from enriched outline entries), it's used directly.
  // Otherwise falls back to searching chatMessages by ID.
  const scrollToMessage = useCallback(
    async (messageId: string, messageIndex?: number) => {
      if (!virtuosoRef.current) return;

      let targetIndex = messageIndex ?? -1;

      // If no index provided, find by ID in chatMessages
      if (targetIndex === -1) {
        const timestampMatch = messageId.match(/^(.+)-\d+$/);
        const timestamp = timestampMatch?.[1] || '';

        for (let i = 0; i < chatMessages.length; i++) {
          const msg = chatMessages[i];
          const msgId = String(msg.id ?? '');

          if (msgId === messageId) {
            targetIndex = i;
            break;
          }

          if (timestamp && msgId.startsWith(timestamp)) {
            targetIndex = i;
            break;
          }
        }
      }

      if (targetIndex === -1) {
        // If not found, try loading older messages (fallback for edge cases)
        if (hasMoreMessages && scrollContainerRef.current) {
          onNavigatingLoadingChange?.(true);
          try {
            const MAX_LOAD_ATTEMPTS = 10;
            for (let i = 0; i < MAX_LOAD_ATTEMPTS; i++) {
              const loaded = await loadOlderMessages(scrollContainerRef.current);
              if (!loaded) break;

              await new Promise((r) => setTimeout(r, 50));

              // Re-search in updated chatMessages — but chatMessages may be stale
              // in this closure. The user will need to click again after loading.
            }
          } finally {
            onNavigatingLoadingChange?.(false);
          }
        }
        return;
      }

      isNavigatingRef.current = true;

      virtuosoRef.current.scrollToIndex({
        index: targetIndex,
        align: 'start',
        behavior: 'smooth',
      });

      // Highlight the message via DOM (still works since virtuoso renders the element)
      setTimeout(() => {
        const element = document.querySelector(`#msg-${CSS.escape(messageId)}`);
        if (element) {
          element.classList.add('outline-highlight');
          setTimeout(() => element.classList.remove('outline-highlight'), 2000);
        }
      }, 300);

      // Keep navigating flag on long enough to suppress any queued auto-scroll effects
      setTimeout(() => {
        isNavigatingRef.current = false;
      }, 600);
    },
    [chatMessages, hasMoreMessages, loadOlderMessages, onNavigatingLoadingChange]
  );

  return {
    scrollContainerRef,
    scrollToBottom,
    scrollToTop,
    isNearBottom,
    isNearTop,
    navigateUserMessages,
    handleScroll,
    loadingTargetSessionIdRef,
    scrollToMessage,
    isNavigatingRef,
    virtuosoRef,
  };
}

/**
 * Custom hook to handle textarea auto-sizing
 * Kept separate as it's unrelated to scrolling behavior
 */
export function useTextareaEffects({
  textareaRef,
  input,
  setIsTextareaExpanded,
}: TextareaEffectsParams) {
  // Initial textarea setup - set to 2 rows height
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = textareaRef.current.scrollHeight + 'px';

      // Check if initially expanded
      const lineHeight = parseInt(window.getComputedStyle(textareaRef.current).lineHeight);
      const isExpanded = textareaRef.current.scrollHeight > lineHeight * 2;
      setIsTextareaExpanded(isExpanded);
    }
  }, [setIsTextareaExpanded, textareaRef]); // Only run once on mount

  // Reset textarea height when input is cleared programmatically
  useEffect(() => {
    if (textareaRef.current && !input.trim()) {
      textareaRef.current.style.height = 'auto';
      setIsTextareaExpanded(false);
    }
  }, [input, textareaRef, setIsTextareaExpanded]);
}

// Backward compatibility exports
export { useChatScroll as useScrollManagement };
export { useTextareaEffects as useScrollEffects };
