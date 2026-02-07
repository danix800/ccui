import { useState, useEffect, useCallback } from 'react';
import { getClaudePermissionSuggestion } from '../utils/claudePermissions';
import { getClaudePermissionSuggestion as getMessagePermissionSuggestion } from '../utils/messageUtils';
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
 * Hook to manage permission-related state for messages
 * @param {Object} message - The message object
 * @param {string} provider - The provider (claude, cursor, etc.)
 * @returns {Object} Permission state and handlers
 */
export function useMessagePermissions(message, provider) {
  const permissionSuggestion = getMessagePermissionSuggestion(message, provider);
  const [permissionGrantState, setPermissionGrantState] = useState('idle');

  useEffect(() => {
    setPermissionGrantState('idle');
  }, [permissionSuggestion?.entry, message.toolId]);

  const handlePermissionGrant = (onGrantToolPermission) => {
    return (suggestion) => {
      if (!onGrantToolPermission) return null;
      const result = onGrantToolPermission(suggestion);
      if (result?.success) {
        setPermissionGrantState('granted');
      } else {
        setPermissionGrantState('error');
      }
      return result;
    };
  };

  return {
    permissionSuggestion,
    permissionGrantState,
    handlePermissionGrant
  };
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

/**
 * Hook for managing permission lists (allowed/disallowed tools or commands)
 */
export function usePermissionManagement() {
  const createAddHandler = useCallback((items, setItems, setNewItem) => {
    return (item) => {
      if (item && !items.includes(item)) {
        setItems([...items, item]);
        setNewItem('');
      }
    };
  }, []);

  const createRemoveHandler = useCallback((items, setItems) => {
    return (item) => {
      setItems(items.filter(i => i !== item));
    };
  }, []);

  return {
    createAddHandler,
    createRemoveHandler,
  };
}
