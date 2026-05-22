import { useState, useEffect, useCallback } from 'react';

import { getClaudePermissionSuggestion as getMessagePermissionSuggestion } from '@/utils/messageUtils';
import { safeLocalStorage } from '@/utils/storageManager';

import type { PermissionRequest } from '@/types/messageHandlers';
import type { WsCommand } from '@shared/models';
import type { UnknownRecord } from '@shared/models/core/common';

const CLAUDE_SETTINGS_KEY = 'claude-settings';

interface ClaudeSettings {
  allowedTools: string[];
  disallowedTools: string[];
  lastUpdated?: string;
}

type PermissionSuggestion = { entry: string } & UnknownRecord;

type Message = { toolId?: string } & UnknownRecord;

type ClaudeStatus = {
  text: string;
  tokens: number;
  can_interrupt: boolean;
} | null;

type ClaudePermissionResponseCommand = Extract<WsCommand, { type: 'claude-permission-response' }>;

interface PermissionHandlingProps {
  selectedSession?: { id: string } | null;
  currentSessionId?: string | null;
  pendingPermissionRequests: PermissionRequest[];
  isLoading: boolean;
  provider: string;
  sendMessage: (message: WsCommand) => void;
  setPermissionMode: (mode: string) => void;
  setPendingPermissionRequests: React.Dispatch<React.SetStateAction<PermissionRequest[]>>;
  setIsLoading: (loading: boolean) => void;
  setCanAbortSession: (canAbort: boolean) => void;
  setClaudeStatus: (status: ClaudeStatus) => void;
}

interface PermissionDecision {
  allow?: boolean;
  updatedInput?: unknown;
  message?: string;
  rememberEntry?: string | null;
}

/**
 * Get Claude settings from localStorage
 */
function getClaudeSettings(): ClaudeSettings {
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
 * @param message - The message object
 * @param provider - The provider (claude, cursor, etc.)
 * @returns Permission state and handlers
 */
export function useMessagePermissions(message: Message, provider: string) {
  const permissionSuggestion = getMessagePermissionSuggestion(message, provider);
  const [permissionGrantState, setPermissionGrantState] = useState<'idle' | 'granted' | 'error'>(
    'idle'
  );

  useEffect(() => {
    setPermissionGrantState('idle');
  }, [message.toolId]);

  const handlePermissionGrant = (
    onGrantToolPermission?: (suggestion: PermissionSuggestion) => { success: boolean } | null
  ) => {
    return (suggestion: PermissionSuggestion) => {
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
    handlePermissionGrant,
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
  isLoading: _isLoading,
  provider,
  sendMessage,
  setPermissionMode,
  setPendingPermissionRequests,
  setIsLoading,
  setCanAbortSession,
  setClaudeStatus,
}: PermissionHandlingProps) {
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
    const hasPendingRequests = pendingPermissionRequests.some(
      (req) => req.sessionId === currentViewSessionId || (!req.sessionId && !currentViewSessionId)
    );
    if (hasPendingRequests) {
      // Restore "waiting for permission" UI state for this session
      setIsLoading(true);
      setCanAbortSession(true);
      setClaudeStatus({
        text: 'Waiting for permission',
        tokens: 0,
        can_interrupt: true,
      });
    }
  }, [
    selectedSession?.id,
    currentSessionId,
    pendingPermissionRequests,
    setIsLoading,
    setCanAbortSession,
    setClaudeStatus,
  ]);

  // Handle granting tool permission - used by MessageComponent for permission error suggestions
  const handleGrantToolPermission = useCallback(
    (suggestion: PermissionSuggestion) => {
      if (!suggestion || provider !== 'claude') {
        return { success: false };
      }
      const settings = getClaudeSettings();
      const entry = suggestion.entry;
      const alreadyAllowed = settings.allowedTools.includes(entry);
      const nextAllowed = alreadyAllowed
        ? settings.allowedTools
        : [...settings.allowedTools, entry];
      const nextDisallowed = settings.disallowedTools.filter((tool) => tool !== entry);
      const updatedSettings: ClaudeSettings = {
        ...settings,
        allowedTools: nextAllowed,
        disallowedTools: nextDisallowed,
        lastUpdated: new Date().toISOString(),
      };
      safeLocalStorage.setItem(CLAUDE_SETTINGS_KEY, JSON.stringify(updatedSettings));
      return { success: true, alreadyAllowed, updatedSettings };
    },
    [provider]
  );

  // Send a UI decision back to the server (single or batched request IDs)
  const handlePermissionDecision = useCallback(
    (requestIds: string | string[], decision: PermissionDecision) => {
      const ids = Array.isArray(requestIds) ? requestIds : [requestIds];
      const validIds = ids.filter(Boolean);
      if (validIds.length === 0) {
        return;
      }

      validIds.forEach((requestId) => {
        // Look up the sessionId from the pending request so the server routes the
        // response to the correct CLI session (prevents session-crossing).
        const matchingReq = pendingPermissionRequests.find((req) => req.requestId === requestId);
        const message: ClaudePermissionResponseCommand = {
          type: 'claude-permission-response',
          requestId,
          sessionId: matchingReq?.sessionId,
          allow: Boolean(decision?.allow),
          updatedInput: decision?.updatedInput,
          message: decision?.message,
          rememberEntry: decision?.rememberEntry,
        };
        sendMessage(message);
      });

      setPendingPermissionRequests((prev) => {
        const next = prev.filter((req) => !validIds.includes(req.requestId));
        if (next.length === 0) {
          setClaudeStatus(null);
        }
        return next;
      });
    },
    [sendMessage, pendingPermissionRequests, setPendingPermissionRequests, setClaudeStatus]
  );

  return {
    handleGrantToolPermission,
    handlePermissionDecision,
  };
}

/**
 * Hook for managing permission lists (allowed/disallowed tools or commands)
 */
export function usePermissionManagement() {
  const createAddHandler = useCallback(
    <T>(items: T[], setItems: (items: T[]) => void, setNewItem: (item: string) => void) => {
      return (item: T) => {
        if (item && !items.includes(item)) {
          setItems([...items, item]);
          setNewItem('');
        }
      };
    },
    []
  );

  const createRemoveHandler = useCallback(<T>(items: T[], setItems: (items: T[]) => void) => {
    return (item: T) => {
      setItems(items.filter((i) => i !== item));
    };
  }, []);

  return {
    createAddHandler,
    createRemoveHandler,
  };
}
