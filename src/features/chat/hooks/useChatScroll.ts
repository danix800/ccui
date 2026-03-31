import { useCallback, useRef, useLayoutEffect, useEffect } from 'react';

import type { ProjectViewModel, SessionListItem } from '@shared/models';
import type { RefObject } from 'react';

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

interface ScrollPosition {
  height: number;
  top: number;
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
 * Consolidated hook for managing scroll behavior in chat interface
 * Merged from useScrollManagement and useScrollEffects
 *
 * Handles:
 * - Auto-scrolling to bottom on new messages
 * - User navigation through messages (Cmd+U)
 * - Infinite loading (load more messages when scrolling up)
 * - Scroll position preservation during paginated loading
 */
export function useChatScroll({
  hasMoreMessages,
  isLoadingMoreMessages,
  selectedSession,
  selectedProject,
  loadSessionMessages,
  setSessionMessages,
  setIsUserScrolledUp,
  setIsAtTop,
  chatMessages,
  autoScrollToBottom,
  isUserScrolledUp,
  isLoadingSessionRef,
  onNavigatingLoadingChange,
  onVisibleMessageIdsChange,
}: ChatScrollParams) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isLoadingMoreRef = useRef<boolean>(false);
  const pendingScrollRestoreRef = useRef<ScrollPosition | null>(null);
  const isNavigatingRef = useRef<boolean>(false);
  const topLoadLockRef = useRef<boolean>(false);
  const currentUserMessageIndexRef = useRef<number>(-1);
  const continueAfterLoadRef = useRef<boolean>(false);
  const loadingTargetSessionIdRef = useRef<string | null>(null);
  const scrollPositionRef = useRef<ScrollPosition>({ height: 0, top: 0 });
  const initialScrollDoneForSessionRef = useRef<string | null>(null);

  // Reset user message navigation index and initial scroll tracking when session changes
  useEffect(() => {
    currentUserMessageIndexRef.current = -1;
    // Reset so the new session gets its initial scroll-to-bottom
    initialScrollDoneForSessionRef.current = null;
  }, [selectedSession?.id]);

  const scrollToBottom = useCallback((smooth?: boolean) => {
    if (scrollContainerRef.current) {
      if (smooth) {
        scrollContainerRef.current.scrollTo({
          top: scrollContainerRef.current.scrollHeight,
          behavior: 'smooth',
        });
      } else {
        scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
      }
      // Don't reset isUserScrolledUp here - let the scroll handler manage it
      // This prevents fighting with user's scroll position during streaming
    }
  }, []);

  const scrollToTop = useCallback((smooth?: boolean) => {
    if (scrollContainerRef.current) {
      if (smooth) {
        scrollContainerRef.current.scrollTo({
          top: 0,
          behavior: 'smooth',
        });
      } else {
        scrollContainerRef.current.scrollTop = 0;
      }
    }
  }, []);

  // Check if user is near the bottom of the scroll container
  const isNearBottom = useCallback(() => {
    if (!scrollContainerRef.current) return false;
    const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
    // Consider "near bottom" if within 50px of the bottom
    return scrollHeight - scrollTop - clientHeight < 50;
  }, []);

  // Check if user is near the top of the scroll container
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

      // Capture target session ID to prevent stale updates
      const targetSessionId = selectedSession.id;

      isLoadingMoreRef.current = true;
      const previousScrollHeight = container.scrollHeight;
      const previousScrollTop = container.scrollTop;

      try {
        const moreMessages = await loadSessionMessages(
          selectedProject.name,
          selectedSession.id,
          true,
          sessionProvider
        );

        // Verify session hasn't changed during async load
        if (
          loadingTargetSessionIdRef.current !== null &&
          loadingTargetSessionIdRef.current !== targetSessionId
        ) {
          console.log(
            '[INFO] SessionListItem changed during older messages load, discarding stale results'
          );
          return false;
        }

        if (moreMessages.length > 0) {
          // Skip scroll restoration when navigating from outline — we'll scroll to target
          if (!isNavigatingRef.current) {
            pendingScrollRestoreRef.current = {
              height: previousScrollHeight,
              top: previousScrollTop,
            };
          }
          // Prepend new messages to the existing ones, deduplicating by ID.
          // Each paginated response may include sidechain & extra parent messages
          // that were already present in earlier pages, so we filter those out.
          setSessionMessages((prev) => {
            const existingIds = new Set(
              prev.map((m) => m.id).filter((id): id is string | number => id != null)
            );
            const unique = moreMessages.filter((m) => !m.id || !existingIds.has(m.id));
            return [...unique, ...prev];
          });
        }
        // Return true only when the API actually returned messages.
        // Returning true for empty results would let the scrollToMessage
        // loop keep firing requests after all pages have been exhausted
        // (the closure may hold a stale hasMoreMessages=true).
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

  // Navigate through user messages (Cmd+U for backward, Cmd+Shift+U for forward)
  const navigateUserMessages = useCallback(
    async (direction: 'backward' | 'forward' = 'backward') => {
      if (!scrollContainerRef.current) return;

      // Find all message elements with user role
      let messageElements = scrollContainerRef.current.querySelectorAll(
        '[data-role="user"]'
      ) as NodeListOf<HTMLElement>;

      // If no user messages found and there are more messages to load, load them first
      if (messageElements.length === 0 && hasMoreMessages) {
        let loaded = false;
        try {
          loaded = await loadOlderMessages(scrollContainerRef.current);
        } catch (err) {
          console.error('Failed to load older messages:', err);
        }

        if (loaded) {
          // Wait a bit for DOM to update, then try again
          continueAfterLoadRef.current = true;
          setTimeout(() => navigateUserMessages(direction), 300);
          return;
        }
      }

      // Re-query after potential load
      messageElements = scrollContainerRef.current.querySelectorAll(
        '[data-role="user"]'
      ) as NodeListOf<HTMLElement>;
      if (messageElements.length === 0) return;

      // Calculate new index based on direction
      const currentIndex = currentUserMessageIndexRef.current;
      const isFirstNavigation = currentIndex === -1 && !continueAfterLoadRef.current;

      let newIndex: number;
      if (isFirstNavigation) {
        // First time navigation - find the user message closest to current scroll position
        const container = scrollContainerRef.current;
        const containerRect = container.getBoundingClientRect();
        const viewportTop = containerRect.top;

        if (direction === 'backward') {
          // Find the last user message that is above or at the viewport top
          newIndex = messageElements.length - 1; // Default to most recent
          for (let i = messageElements.length - 1; i >= 0; i--) {
            const msgRect = messageElements[i].getBoundingClientRect();
            // If this message is above the viewport top (or near it), use it as starting point
            if (msgRect.top < viewportTop + 50) {
              newIndex = i;
              break;
            }
          }
        } else {
          // Forward: start from first message
          newIndex = 0;
        }
      } else if (continueAfterLoadRef.current) {
        // Continuing after loading more messages - go to first user message (oldest in new batch)
        continueAfterLoadRef.current = false;
        newIndex = 0; // After prepending, index 0 is now the oldest loaded user message
      } else {
        if (direction === 'backward') {
          // Go to previous (older) message
          newIndex = currentIndex - 1;

          // If we reached the beginning but there are more messages to load
          if (newIndex < 0 && hasMoreMessages) {
            const loaded = await loadOlderMessages(scrollContainerRef.current);
            if (loaded) {
              // Mark that we're continuing after load, then retry
              currentUserMessageIndexRef.current = -1;
              continueAfterLoadRef.current = true;
              setTimeout(() => navigateUserMessages(direction), 300);
              return;
            }
            // No more messages available, stay at first message
            newIndex = 0;
          } else if (newIndex < 0) {
            // No more messages, stay at first
            newIndex = 0;
          }
        } else {
          // Go to next (newer) message
          newIndex = currentIndex + 1;
          if (newIndex >= messageElements.length) {
            // Reached the end, stay at last message
            newIndex = messageElements.length - 1;
          }
        }
      }

      // Update the index (using ref, no re-render)
      currentUserMessageIndexRef.current = newIndex;

      // Scroll to the target message
      const targetMessage = messageElements[newIndex];
      if (targetMessage) {
        // Set flag to prevent scroll handler from loading more messages during navigation
        isNavigatingRef.current = true;
        targetMessage.scrollIntoView({ behavior: 'smooth', block: 'start' });
        // Reset flag after scroll animation completes
        setTimeout(() => {
          isNavigatingRef.current = false;
        }, 500);
      }
    },
    [hasMoreMessages, loadOlderMessages]
  );

  // Handle scroll events to detect when user manually scrolls up and load more messages
  const handleScroll = useCallback(async () => {
    if (scrollContainerRef.current) {
      const container = scrollContainerRef.current;
      const nearBottom = isNearBottom();
      setIsUserScrolledUp(!nearBottom);
      setIsAtTop?.(isNearTop());

      // Track all messages currently visible in the viewport
      if (onVisibleMessageIdsChange) {
        const containerRect = container.getBoundingClientRect();
        const msgs = container.querySelectorAll('[id^="msg-"]');
        const visibleIds = new Set<string>();
        for (const el of msgs) {
          const rect = el.getBoundingClientRect();
          // Skip elements entirely above the viewport
          if (rect.bottom <= containerRect.top) continue;
          // Stop once we pass below the viewport
          if (rect.top >= containerRect.bottom) break;
          visibleIds.add(el.id.replace('msg-', ''));
        }
        onVisibleMessageIdsChange(visibleIds);
      }

      // Skip loading more messages during programmatic navigation (Cmd+U)
      if (isNavigatingRef.current) return;

      // Check if we should load more messages (scrolled near top)
      const scrolledNearTop = container.scrollTop < 100;
      if (!scrolledNearTop) {
        topLoadLockRef.current = false;
      } else if (!topLoadLockRef.current) {
        const didLoad = await loadOlderMessages(container);
        if (didLoad) {
          topLoadLockRef.current = true;
        }
      }
    }
  }, [
    isNearBottom,
    isNearTop,
    loadOlderMessages,
    setIsAtTop,
    setIsUserScrolledUp,
    onVisibleMessageIdsChange,
  ]);

  // Restore scroll position after paginated messages render
  useLayoutEffect(() => {
    if (!pendingScrollRestoreRef.current || !scrollContainerRef.current) return;

    const { height, top } = pendingScrollRestoreRef.current;
    const container = scrollContainerRef.current;

    // Calculate new scroll position maintaining relative position
    const heightDiff = container.scrollHeight - height;

    // If no height difference, the new messages haven't rendered yet.
    // This happens when an intermediate render (e.g. isLoadingMoreMessages changing)
    // fires before the actual message prepend render. Leave the ref intact so the
    // next render can perform the restoration.
    if (heightDiff <= 0) return;

    const newScrollTop = top + heightDiff;

    container.scrollTop = newScrollTop;
    pendingScrollRestoreRef.current = null;
  });

  // Capture scroll position before render when auto-scroll is disabled
  useEffect(() => {
    if (!autoScrollToBottom && scrollContainerRef.current) {
      const container = scrollContainerRef.current;
      scrollPositionRef.current = {
        height: container.scrollHeight,
        top: container.scrollTop,
      };
    }
  });

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    if (isNavigatingRef.current) return;
    if (scrollContainerRef.current && chatMessages.length > 0) {
      if (autoScrollToBottom) {
        // If auto-scroll is enabled, always scroll to bottom unless user has manually scrolled up
        if (!isUserScrolledUp) {
          setTimeout(() => scrollToBottom(), 50); // Small delay to ensure DOM is updated
        }
      } else {
        // When auto-scroll is disabled, preserve the visual position
        const container = scrollContainerRef.current;
        const prevHeight = scrollPositionRef.current.height;
        const prevTop = scrollPositionRef.current.top;
        const newHeight = container.scrollHeight;
        const heightDiff = newHeight - prevHeight;

        // If content was added above the current view, adjust scroll position
        if (heightDiff > 0 && prevTop > 0) {
          container.scrollTop = prevTop + heightDiff;
        }
      }
    }
  }, [chatMessages.length, isUserScrolledUp, scrollToBottom, autoScrollToBottom]);

  // Scroll to bottom when messages first load after session switch
  // Uses a ref to ensure we only scroll once per session, not on every
  // chatMessages.length change (which also fires during pagination).
  useEffect(() => {
    const sessionId = selectedSession?.id ?? null;
    if (initialScrollDoneForSessionRef.current === sessionId) return;

    if (scrollContainerRef.current && chatMessages.length > 0 && !isLoadingSessionRef?.current) {
      // Mark this session as having been scrolled to bottom
      initialScrollDoneForSessionRef.current = sessionId;
      // Only scroll if we're not in the middle of loading a session
      // This prevents the "double scroll" effect during session switching
      // Reset scroll state when switching sessions
      setIsUserScrolledUp(false);
      setTimeout(() => {
        scrollToBottom();
        // After scrolling, the scroll event handler will naturally set isUserScrolledUp based on position
      }, 200); // Delay to ensure full rendering
    }
  }, [
    selectedSession?.id,
    selectedProject?.name,
    chatMessages.length,
    isLoadingSessionRef,
    setIsUserScrolledUp,
    scrollToBottom,
  ]);

  // Add scroll event listener to detect user scrolling
  useEffect(() => {
    const scrollContainer = scrollContainerRef.current;
    if (scrollContainer) {
      scrollContainer.addEventListener('scroll', handleScroll);
      return () => scrollContainer.removeEventListener('scroll', handleScroll);
    }
  }, [handleScroll]);

  // Global keyboard shortcut: Cmd/Ctrl + U to navigate user messages
  // Cmd/Ctrl + U: go to previous (older) user message
  // Cmd/Ctrl + Shift + U: go to next (newer) user message
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'u') {
        e.preventDefault();
        if (e.shiftKey) {
          // Cmd/Ctrl + Shift + U: go forward (to newer messages)
          navigateUserMessages('forward');
        } else {
          // Cmd/Ctrl + U: go backward (to older messages)
          navigateUserMessages('backward');
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [navigateUserMessages]);

  const scrollToMessage = useCallback(
    async (messageId: string) => {
      if (!scrollContainerRef.current) return;

      const container = scrollContainerRef.current;

      // Extract timestamp from the messageId (format: "timestamp-index")
      // Used as fallback when exact ID match fails after loading more messages
      const timestampMatch = messageId.match(/^(.+)-\d+$/);
      const timestamp = timestampMatch?.[1] || '';

      const findElement = (): Element | null => {
        // Try exact ID match first
        const exact = container.querySelector(`#msg-${CSS.escape(messageId)}`);
        if (exact) return exact;

        // Fallback: find by timestamp prefix (handles ID remapping mismatch)
        if (timestamp) {
          const allMsgs = container.querySelectorAll('[id^="msg-"]');
          for (const el of allMsgs) {
            const elId = el.id.replace('msg-', '');
            if (elId.startsWith(timestamp)) return el;
          }
        }
        return null;
      };

      isNavigatingRef.current = true;

      // Try to find the element directly first
      let element = findElement();

      // If not found, load older messages until found or exhausted
      if (!element) {
        onNavigatingLoadingChange?.(true);
        try {
          const MAX_LOAD_ATTEMPTS = 50;
          for (let i = 0; i < MAX_LOAD_ATTEMPTS; i++) {
            const loaded = await loadOlderMessages(container);
            if (!loaded) break;

            // Wait for React render cycle to complete (useLayoutEffect + paint)
            await new Promise((r) => setTimeout(r, 50));

            element = findElement();
            if (element) break;
          }
        } finally {
          onNavigatingLoadingChange?.(false);
        }
      }

      if (element) {
        // Wait for any pending React effects to settle
        await new Promise((r) => setTimeout(r, 50));
        pendingScrollRestoreRef.current = null;
        element.scrollIntoView({ behavior: 'smooth', block: 'start' });
        element.classList.add('outline-highlight');
        setTimeout(() => element!.classList.remove('outline-highlight'), 2000);
      }

      // Keep navigating flag on long enough to suppress any queued auto-scroll effects
      setTimeout(() => {
        isNavigatingRef.current = false;
      }, 300);
    },
    [loadOlderMessages, onNavigatingLoadingChange]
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
    scrollPositionRef,
    scrollToMessage,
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
