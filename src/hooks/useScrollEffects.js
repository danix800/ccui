import { useEffect, useRef } from 'react';

/**
 * Custom hook to handle scroll effects and user message navigation
 * Extracted from ChatInterface.jsx to reduce component complexity
 */
export function useScrollEffects({
  scrollContainerRef,
  chatMessages,
  selectedSession,
  selectedProject,
  autoScrollToBottom,
  isUserScrolledUp,
  isLoadingSessionRef,
  setIsUserScrolledUp,
  scrollToBottom,
  handleScroll,
  navigateUserMessages
}) {
  // Ref for scroll position preservation
  const scrollPositionRef = useRef({ height: 0, top: 0 });

  // Capture scroll position before render when auto-scroll is disabled
  useEffect(() => {
    if (!autoScrollToBottom && scrollContainerRef.current) {
      const container = scrollContainerRef.current;
      scrollPositionRef.current = {
        height: container.scrollHeight,
        top: container.scrollTop
      };
    }
  });

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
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
  }, [chatMessages.length, isUserScrolledUp, scrollToBottom, autoScrollToBottom, scrollContainerRef]);

  // Scroll to bottom when messages first load after session switch
  useEffect(() => {
    if (scrollContainerRef.current && chatMessages.length > 0 && !isLoadingSessionRef.current) {
      // Only scroll if we're not in the middle of loading a session
      // This prevents the "double scroll" effect during session switching
      // Reset scroll state when switching sessions
      setIsUserScrolledUp(false);
      setTimeout(() => {
        scrollToBottom();
        // After scrolling, the scroll event handler will naturally set isUserScrolledUp based on position
      }, 200); // Delay to ensure full rendering
    }
  }, [selectedSession?.id, selectedProject?.name, scrollContainerRef, chatMessages.length, isLoadingSessionRef, setIsUserScrolledUp, scrollToBottom]); // Only trigger when session/project changes

  // Add scroll event listener to detect user scrolling
  useEffect(() => {
    const scrollContainer = scrollContainerRef.current;
    if (scrollContainer) {
      scrollContainer.addEventListener('scroll', handleScroll);
      return () => scrollContainer.removeEventListener('scroll', handleScroll);
    }
  }, [handleScroll, scrollContainerRef]);

  // Global keyboard shortcut: Cmd/Ctrl + U to navigate user messages
  // Cmd/Ctrl + U: go to previous (older) user message
  // Cmd/Ctrl + Shift + U: go to next (newer) user message
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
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

  return {
    scrollPositionRef
  };
}

/**
 * Custom hook to handle textarea auto-sizing
 * Extracted from ChatInterface.jsx to reduce component complexity
 */
export function useTextareaEffects({
  textareaRef,
  input,
  setIsTextareaExpanded
}) {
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
  }, []); // Only run once on mount

  // Reset textarea height when input is cleared programmatically
  useEffect(() => {
    if (textareaRef.current && !input.trim()) {
      textareaRef.current.style.height = 'auto';
      setIsTextareaExpanded(false);
    }
  }, [input, textareaRef, setIsTextareaExpanded]);
}
