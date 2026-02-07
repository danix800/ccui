import { useCallback, useEffect } from 'react';

/**
 * Custom hook to handle session-related actions and effects
 * Extracted from ChatInterface.jsx to reduce component complexity
 */
export function useSessionActions({
  currentSessionId,
  selectedSession,
  processingSessions,
  isLoading,
  canAbortSession,
  provider,
  permissionMode,
  sendMessage,
  onSessionProcessing,
  setChatMessages,
  setInput,
  setIsLoading,
  setCanAbortSession,
  setPermissionMode,
  setClaudeStatus
}) {
  // Track processing state: notify parent when isLoading becomes true
  useEffect(() => {
    const activeSessionId = currentSessionId || selectedSession?.id;
    if (activeSessionId && isLoading && onSessionProcessing) {
      onSessionProcessing(activeSessionId);
    }
  }, [isLoading, currentSessionId, selectedSession?.id, onSessionProcessing]);

  // Restore processing state when switching to a processing session
  useEffect(() => {
    const activeSessionId = currentSessionId || selectedSession?.id;

    if (activeSessionId && processingSessions) {
      const shouldBeProcessing = processingSessions.has(activeSessionId);
      if (shouldBeProcessing && !isLoading) {
        setIsLoading(true);
        setCanAbortSession(true); // Assume processing sessions can be aborted
      }
    }
  }, [currentSessionId, selectedSession?.id, processingSessions, isLoading, setIsLoading, setCanAbortSession]);

  const handleNewSession = useCallback(() => {
    setChatMessages([]);
    setInput('');
    setIsLoading(false);
    setCanAbortSession(false);
  }, [setChatMessages, setInput, setIsLoading, setCanAbortSession]);

  const handleAbortSession = useCallback(() => {
    if (currentSessionId && canAbortSession) {
      sendMessage({
        type: 'abort-session',
        sessionId: currentSessionId,
        provider: provider
      });
    }
  }, [currentSessionId, canAbortSession, sendMessage, provider]);

  const handleModeSwitch = useCallback(() => {
    // Codex doesn't support plan mode
    const modes = provider === 'codex'
      ? ['default', 'acceptEdits', 'bypassPermissions']
      : ['default', 'acceptEdits', 'bypassPermissions', 'plan'];
    const currentIndex = modes.indexOf(permissionMode);
    const nextIndex = (currentIndex + 1) % modes.length;
    const newMode = modes[nextIndex];
    setPermissionMode(newMode);

    // Save mode for this session
    if (selectedSession?.id) {
      localStorage.setItem(`permissionMode-${selectedSession.id}`, newMode);
    }
  }, [provider, permissionMode, selectedSession?.id, setPermissionMode]);

  const handleEndSession = useCallback(() => {
    const sessionId = currentSessionId || selectedSession?.id;
    if (sessionId) {
      sendMessage({
        type: 'abort-session',
        sessionId,
        provider
      });
      setCanAbortSession(false);
      setIsLoading(false);
      setClaudeStatus(null);
    }
  }, [currentSessionId, selectedSession?.id, sendMessage, provider, setCanAbortSession, setIsLoading, setClaudeStatus]);

  return {
    handleNewSession,
    handleAbortSession,
    handleModeSwitch,
    handleEndSession
  };
}
