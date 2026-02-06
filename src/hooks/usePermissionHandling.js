import { useCallback, useEffect } from 'react';
import { getClaudePermissionSuggestion } from '../utils/claudePermissions';
import { safeLocalStorage } from '../utils/storageManager.js';

const CLAUDE_SETTINGS_KEY = 'claude-settings';

/**
 * Get Claude settings from localStorage
 */
function getClaudeSettings() {
  const stored = safeLocalStorage.getItem(CLAUDE_SETTINGS_KEY);
  if (stored) {
    try {
      return JSON.parse(stored);
    } catch {
      return { allowedTools: [], disallowedTools: [] };
    }
  }
  return { allowedTools: [], disallowedTools: [] };
}

/**
 * Custom hook to handle permission-related functionality
 * Extracted from ChatInterface.jsx to reduce component complexity
 */
export function usePermissionHandling({
  selectedSession,
  currentSessionId,
  pendingPermissionRequests,
  isLoading,
  provider,
  sendMessage,
  setPermissionMode,
  setPendingPermissionRequests,
  setIsLoading,
  setCanAbortSession,
  setClaudeStatus
}) {
  // Load permission mode for the current session
  useEffect(() => {
    if (selectedSession?.id) {
      const savedMode = localStorage.getItem(`permissionMode-${selectedSession.id}`);
      if (savedMode) {
        setPermissionMode(savedMode);
      } else {
        setPermissionMode('default');
      }
    }
  }, [selectedSession?.id, setPermissionMode]);

  // Restore UI state if the session has pending permission requests
  useEffect(() => {
    const currentViewSessionId = selectedSession?.id || currentSessionId;
    const hasPendingRequests = pendingPermissionRequests.some(req =>
      req.sessionId === currentViewSessionId || (!req.sessionId && !currentViewSessionId)
    );
    if (hasPendingRequests) {
      // Restore "waiting for permission" UI state for this session
      setIsLoading(true);
      setCanAbortSession(true);
      setClaudeStatus({
        text: 'Waiting for permission',
        tokens: 0,
        can_interrupt: true
      });
    }
  }, [selectedSession?.id, currentSessionId, pendingPermissionRequests, setIsLoading, setCanAbortSession, setClaudeStatus]);

  // Handle granting tool permission - used by MessageComponent for permission error suggestions
  const handleGrantToolPermission = useCallback((suggestion) => {
    if (!suggestion || provider !== 'claude') {
      return { success: false };
    }
    const settings = getClaudeSettings();
    const entry = suggestion.entry;
    const alreadyAllowed = settings.allowedTools.includes(entry);
    const nextAllowed = alreadyAllowed ? settings.allowedTools : [...settings.allowedTools, entry];
    const nextDisallowed = settings.disallowedTools.filter(tool => tool !== entry);
    const updatedSettings = {
      ...settings,
      allowedTools: nextAllowed,
      disallowedTools: nextDisallowed,
      lastUpdated: new Date().toISOString()
    };
    safeLocalStorage.setItem(CLAUDE_SETTINGS_KEY, JSON.stringify(updatedSettings));
    return { success: true, alreadyAllowed, updatedSettings };
  }, [provider]);

  // Send a UI decision back to the server (single or batched request IDs)
  const handlePermissionDecision = useCallback((requestIds, decision) => {
    const ids = Array.isArray(requestIds) ? requestIds : [requestIds];
    const validIds = ids.filter(Boolean);
    if (validIds.length === 0) {
      return;
    }

    validIds.forEach((requestId) => {
      sendMessage({
        type: 'claude-permission-response',
        requestId,
        allow: Boolean(decision?.allow),
        updatedInput: decision?.updatedInput,
        message: decision?.message,
        rememberEntry: decision?.rememberEntry
      });
    });

    setPendingPermissionRequests(prev => {
      const next = prev.filter(req => !validIds.includes(req.requestId));
      if (next.length === 0) {
        setClaudeStatus(null);
      }
      return next;
    });
  }, [sendMessage, setPendingPermissionRequests, setClaudeStatus]);

  return {
    handleGrantToolPermission,
    handlePermissionDecision
  };
}
