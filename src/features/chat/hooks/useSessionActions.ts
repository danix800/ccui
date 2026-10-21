import { useCallback, useEffect } from 'react';

import type { WsCommand, SessionListItem } from '@shared/models';

type AbortSessionCommand = Extract<WsCommand, { type: 'abort-session' }>;

interface UseSessionActionsProps<TChatMessage = unknown> {
  currentSessionId: string | null;
  selectedSession: SessionListItem | null;
  processingSessions: Set<string> | null;
  isLoading: boolean;
  canAbortSession: boolean;
  provider: string;
  permissionMode: string;
  sendMessage: (message: WsCommand) => void;
  onSessionProcessing?: (sessionId: string) => void;
  setChatMessages: React.Dispatch<React.SetStateAction<TChatMessage[]>>;
  setInput: (input: string) => void;
  setIsLoading: (loading: boolean) => void;
  setCanAbortSession: (canAbort: boolean) => void;
  setPermissionMode: (mode: string) => void;
  setClaudeStatus: (status: string | null) => void;
}

interface UseSessionActionsReturn {
  handleNewSession: () => void;
  handleAbortSession: () => void;
  handleModeSwitch: () => void;
  handleEndSession: () => void;
}

/**
 * Custom hook to handle session-related actions and effects
 * Extracted from ChatInterface.jsx to reduce component complexity
 */
export function useSessionActions<TChatMessage = unknown>({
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
  setClaudeStatus,
}: UseSessionActionsProps<TChatMessage>): UseSessionActionsReturn {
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
  }, [
    currentSessionId,
    selectedSession?.id,
    processingSessions,
    isLoading,
    setIsLoading,
    setCanAbortSession,
  ]);

  const handleNewSession = useCallback(() => {
    setChatMessages([]);
    setInput('');
    setIsLoading(false);
    setCanAbortSession(false);
  }, [setChatMessages, setInput, setIsLoading, setCanAbortSession]);

  const handleAbortSession = useCallback(() => {
    if (currentSessionId && canAbortSession) {
      const message: AbortSessionCommand = {
        type: 'abort-session',
        sessionId: currentSessionId,
        provider,
      };
      sendMessage(message);
    }
  }, [currentSessionId, canAbortSession, sendMessage, provider]);

  const handleModeSwitch = useCallback(() => {
    // Codex doesn't support plan mode
    const modes =
      provider === 'codex' || provider === 'opencode' || provider === 'dsh'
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
      const message: AbortSessionCommand = {
        type: 'abort-session',
        sessionId,
        provider,
      };
      sendMessage(message);
      setCanAbortSession(false);
      setIsLoading(false);
      setClaudeStatus(null);
    }
  }, [
    currentSessionId,
    selectedSession?.id,
    sendMessage,
    provider,
    setCanAbortSession,
    setIsLoading,
    setClaudeStatus,
  ]);

  return {
    handleNewSession,
    handleAbortSession,
    handleModeSwitch,
    handleEndSession,
  };
}
