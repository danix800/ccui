/**
 * Custom hook to detect and categorize session changes
 * Extracted from useSessionLoader.js to separate concerns
 */
export function useSessionChangeDetector({
  selectedSession,
  currentSessionId,
  hasInitialLoadRef,
  isSystemSessionChangeRef
}) {
  const getSessionChangeInfo = () => {
    if (!selectedSession) {
      return {
        type: 'new_session',
        sessionChanged: false,
        isInitialLoad: false,
        shouldLoadMessages: !isSystemSessionChangeRef.current && currentSessionId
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
      type: sessionChanged ? 'session_changed' : isFirstLoad ? 'first_load' : isInitialLoad ? 'initial_load' : 'same_session',
      sessionChanged,
      isInitialLoad,
      isFirstLoad,
      shouldLoadMessages: sessionChanged || isFirstLoad || isInitialLoad
    };
  };

  const markInitialLoadComplete = () => {
    hasInitialLoadRef.current = true;
  };

  const resetSystemSessionChange = (setIsSystemSessionChange) => {
    isSystemSessionChangeRef.current = false;
    setIsSystemSessionChange(false);
  };

  return {
    getSessionChangeInfo,
    markInitialLoadComplete,
    resetSystemSessionChange
  };
}