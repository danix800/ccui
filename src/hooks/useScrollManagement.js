import { useCallback, useRef, useLayoutEffect, useEffect } from 'react';

/**
 * Custom hook for managing scroll behavior in chat interface
 * Handles auto-scrolling, user navigation, and infinite loading
 */
export function useScrollManagement({
  hasMoreMessages,
  isLoadingMoreMessages,
  selectedSession,
  selectedProject,
  loadSessionMessages,
  setSessionMessages,
  setIsUserScrolledUp
}) {
  const scrollContainerRef = useRef(null);
  const isLoadingMoreRef = useRef(false);
  const pendingScrollRestoreRef = useRef(null);
  const isNavigatingRef = useRef(false);
  const topLoadLockRef = useRef(false);
  const currentUserMessageIndexRef = useRef(-1);
  const continueAfterLoadRef = useRef(false);
  const loadingTargetSessionIdRef = useRef(null);

  // Reset user message navigation index when session changes
  useEffect(() => {
    currentUserMessageIndexRef.current = -1;
  }, [selectedSession?.id]);

  const scrollToBottom = useCallback(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
      // Don't reset isUserScrolledUp here - let the scroll handler manage it
      // This prevents fighting with user's scroll position during streaming
    }
  }, []);

  // Check if user is near the bottom of the scroll container
  const isNearBottom = useCallback(() => {
    if (!scrollContainerRef.current) return false;
    const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
    // Consider "near bottom" if within 50px of the bottom
    return scrollHeight - scrollTop - clientHeight < 50;
  }, []);

  const loadOlderMessages = useCallback(async (container) => {
    if (!container || isLoadingMoreRef.current || isLoadingMoreMessages) return false;
    if (!hasMoreMessages || !selectedSession || !selectedProject) return false;

    const sessionProvider = selectedSession.__provider || 'claude';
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
      if (loadingTargetSessionIdRef.current !== null && loadingTargetSessionIdRef.current !== targetSessionId) {
        console.log('[INFO] Session changed during older messages load, discarding stale results');
        return false;
      }

      if (moreMessages.length > 0) {
        pendingScrollRestoreRef.current = {
          height: previousScrollHeight,
          top: previousScrollTop
        };
        // Prepend new messages to the existing ones
        setSessionMessages(prev => [...moreMessages, ...prev]);
      }
      return true;
    } finally {
      isLoadingMoreRef.current = false;
    }
  }, [hasMoreMessages, isLoadingMoreMessages, selectedSession, selectedProject, loadSessionMessages, setSessionMessages]);

  // Navigate through user messages (Cmd+U for backward, Cmd+Shift+U for forward)
  const navigateUserMessages = useCallback(async (direction = 'backward') => {
    if (!scrollContainerRef.current) return;

    // Find all message elements with user role
    let messageElements = scrollContainerRef.current.querySelectorAll('[data-role="user"]');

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
    messageElements = scrollContainerRef.current.querySelectorAll('[data-role="user"]');
    if (messageElements.length === 0) return;

    // Calculate new index based on direction
    const currentIndex = currentUserMessageIndexRef.current;
    const isFirstNavigation = currentIndex === -1 && !continueAfterLoadRef.current;

    let newIndex;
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
  }, [hasMoreMessages, loadOlderMessages]);

  // Handle scroll events to detect when user manually scrolls up and load more messages
  const handleScroll = useCallback(async () => {
    if (scrollContainerRef.current) {
      const container = scrollContainerRef.current;
      const nearBottom = isNearBottom();
      setIsUserScrolledUp(!nearBottom);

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
  }, [isNearBottom, loadOlderMessages, setIsUserScrolledUp]);

  // Restore scroll position after paginated messages render
  useLayoutEffect(() => {
    if (!pendingScrollRestoreRef.current || !scrollContainerRef.current) return;

    const { height, top } = pendingScrollRestoreRef.current;
    const container = scrollContainerRef.current;

    // Calculate new scroll position maintaining relative position
    const heightDiff = container.scrollHeight - height;
    const newScrollTop = top + heightDiff;

    container.scrollTop = newScrollTop;
    pendingScrollRestoreRef.current = null;
  });

  return {
    scrollContainerRef,
    scrollToBottom,
    isNearBottom,
    navigateUserMessages,
    handleScroll,
    loadingTargetSessionIdRef
  };
}