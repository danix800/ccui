import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type { PermissionRequest } from '@/types/messageHandlers';
import type { SessionListItem } from '@shared/models';
import type { UnknownRecord } from '@shared/models/core/common';

/** Provider type */
type Provider = 'claude' | 'cursor' | 'codex' | 'opencode' | 'dsh';

const log = createLogger('PermissionBanner');

interface PermissionBannerProps {
  currentSessionId?: string | null;
  handlePermissionDecision?: (
    requestId: string | string[],
    decision: { allow: boolean; message?: string; rememberEntry?: string | null }
  ) => void;
  isLoading?: boolean;
  pendingPermissionRequests?: PermissionRequest[];
  pendingViewSessionRef?: React.RefObject<{ sessionId?: string | null }>;
  provider?: Provider;
  selectedSession?: SessionListItem | null;
}

// Helper to parse JSON safely
function safeJsonParse(value: unknown): UnknownRecord | null {
  try {
    return JSON.parse(value as string);
  } catch {
    return null;
  }
}

// Helper to build permission entry from tool name and input
function buildClaudeToolPermissionEntry(toolName: string, toolInput: string): string | null {
  if (!toolName) return null;
  if (toolName !== 'Bash') return toolName;

  const parsed = safeJsonParse(toolInput);
  const command = typeof parsed?.command === 'string' ? parsed.command.trim() : '';
  if (!command) return toolName;

  const tokens = command.split(/\s+/);
  if (tokens.length === 0) return toolName;

  // For Bash, allow the command family instead of every Bash invocation.
  if (tokens[0] === 'git' && tokens[1]) {
    return `Bash(${tokens[0]} ${tokens[1]}:*)`;
  }
  return `Bash(${tokens[0]}:*)`;
}

// Normalize tool inputs for display in the permission banner
function formatToolInputForDisplay(input: unknown): string {
  if (input === undefined || input === null) return '';
  if (typeof input === 'string') return input;
  try {
    return JSON.stringify(input, null, 2);
  } catch {
    return String(input);
  }
}

// Get Claude settings from localStorage
function getClaudeSettings(): {
  allowedTools: string[];
  disallowedTools: string[];
  skipPermissions: boolean;
  projectSortOrder: string;
} {
  try {
    const savedSettings = localStorage.getItem('claude-settings');
    if (savedSettings) {
      const parsed = JSON.parse(savedSettings);
      return {
        allowedTools: Array.isArray(parsed.allowedTools) ? parsed.allowedTools : [],
        disallowedTools: Array.isArray(parsed.disallowedTools) ? parsed.disallowedTools : [],
        skipPermissions: Boolean(parsed.skipPermissions),
        projectSortOrder: parsed.projectSortOrder || 'name',
      };
    }
  } catch (_error) {
    log.error('error loading Claude settings', { err: _error });
  }
  return {
    allowedTools: [],
    disallowedTools: [],
    skipPermissions: false,
    projectSortOrder: 'name',
  };
}

// Grant permission for a tool
function grantClaudeToolPermission(entry: string): {
  success: boolean;
  alreadyAllowed?: boolean;
  updatedSettings?: UnknownRecord;
} {
  if (!entry) return { success: false };

  try {
    const settings = getClaudeSettings();
    const alreadyAllowed = settings.allowedTools.includes(entry);
    const nextAllowed = alreadyAllowed ? settings.allowedTools : [...settings.allowedTools, entry];
    const nextDisallowed = settings.disallowedTools.filter((tool: string) => tool !== entry);
    const updatedSettings = {
      ...settings,
      allowedTools: nextAllowed,
      disallowedTools: nextDisallowed,
      lastUpdated: new Date().toISOString(),
    };
    localStorage.setItem('claude-settings', JSON.stringify(updatedSettings));

    // Sync to backend so send_msg resume and cross-browser sessions
    // pick up the latest allowedTools (fire-and-forget, don't block UI)
    try {
      const cursor = JSON.parse(localStorage.getItem('cursor-tools-settings') || '{}');
      const codex = JSON.parse(localStorage.getItem('codex-settings') || '{}');
      authenticatedFetch('/api/settings/provider-settings', {
        method: 'POST',
        body: JSON.stringify({
          settings: { claude: updatedSettings, cursor, codex },
        }),
      }).catch((err) => {
        log.warn('failed to sync tool approval to backend', { err });
      });
    } catch (_syncErr) {
      // Best-effort sync, don't block on failure
    }

    return { success: true, alreadyAllowed, updatedSettings };
  } catch (_error) {
    log.error('error saving Claude settings', { err: _error });
    return { success: false };
  }
}

/** Per-request card. */
const PermissionCard: React.FC<{
  request: PermissionRequest;
  currentSessionRequests: PermissionRequest[];
  handlePermissionDecision?: PermissionBannerProps['handlePermissionDecision'];
  handleGrantToolPermission: (suggestion: { entry: string; toolName: string }) => {
    success: boolean;
  };
  t: (key: string, fallback: string) => string;
}> = ({
  request,
  currentSessionRequests,
  handlePermissionDecision,
  handleGrantToolPermission,
  t,
}) => {
  const rawInput = formatToolInputForDisplay(request.input);
  const permissionEntry = buildClaudeToolPermissionEntry(request.toolName, rawInput);
  const settings = getClaudeSettings();
  const alreadyAllowed = permissionEntry ? settings.allowedTools.includes(permissionEntry) : false;
  const rememberLabel = alreadyAllowed
    ? t('permission.allowSaved', 'Allow (saved)')
    : t('permission.allowAndRemember', 'Allow & remember');

  const matchingRequestIds = permissionEntry
    ? currentSessionRequests
        .filter(
          (item: PermissionRequest) =>
            buildClaudeToolPermissionEntry(item.toolName, formatToolInputForDisplay(item.input)) ===
            permissionEntry
        )
        .map((item: PermissionRequest) => item.requestId)
    : [request.requestId];

  return (
    <div className="relative overflow-hidden rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-3 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-amber-900 dark:text-amber-100">
            {t('permission.required', 'Permission required')}
          </div>
          <div className="text-xs text-amber-800 dark:text-amber-200">
            {t('permission.tool', 'Tool')}: <span className="font-mono">{request.toolName}</span>
          </div>
        </div>
        {permissionEntry && (
          <div className="text-xs text-amber-700 dark:text-amber-300">
            {t('permission.allowRule', 'Allow rule')}:{' '}
            <span className="font-mono">{permissionEntry}</span>
          </div>
        )}
      </div>

      {rawInput && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-amber-800 dark:text-amber-200 hover:text-amber-900 dark:hover:text-amber-100">
            {t('permission.viewInput', 'View tool input')}
          </summary>
          <pre className="mt-2 max-h-40 overflow-auto rounded-md bg-white/80 dark:bg-gray-900/60 border border-amber-200/60 dark:border-amber-800/60 p-2 text-xs text-amber-900 dark:text-amber-100 whitespace-pre-wrap">
            {rawInput}
          </pre>
        </details>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => handlePermissionDecision?.(request.requestId, { allow: true })}
          className="inline-flex items-center gap-2 rounded-md text-xs font-medium px-3 py-1.5 transition-colors bg-amber-600 text-white hover:bg-amber-700"
        >
          {t('permission.allowOnce', 'Allow once')}
        </button>
        <button
          type="button"
          disabled={!permissionEntry}
          onClick={() => {
            if (permissionEntry && !alreadyAllowed) {
              handleGrantToolPermission({
                entry: permissionEntry,
                toolName: request.toolName,
              });
            }
            handlePermissionDecision?.(matchingRequestIds, {
              allow: true,
              rememberEntry: permissionEntry,
            });
          }}
          className={`inline-flex items-center gap-2 rounded-md text-xs font-medium px-3 py-1.5 border transition-colors ${
            !permissionEntry
              ? 'border-gray-300 text-gray-400 cursor-not-allowed'
              : 'border-amber-300 text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:text-amber-100 dark:hover:bg-amber-900/30'
          }`}
        >
          {rememberLabel}
        </button>
        <button
          type="button"
          onClick={() =>
            handlePermissionDecision?.(request.requestId, {
              allow: false,
              message: 'User denied tool use',
            })
          }
          className="inline-flex items-center gap-2 rounded-md text-xs font-medium px-3 py-1.5 border transition-colors border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-200 dark:hover:bg-red-900/30"
        >
          {t('permission.deny', 'Deny')}
        </button>
      </div>
    </div>
  );
};

const PermissionBanner: React.FC<PermissionBannerProps> = ({
  pendingPermissionRequests,
  currentSessionId,
  selectedSession,
  isLoading,
  pendingViewSessionRef,
  handlePermissionDecision,
  provider,
}) => {
  const { t } = useTranslation('chat');

  const handleGrantToolPermission = useCallback(
    (suggestion: { entry: string; toolName: string }) => {
      if (!suggestion || provider !== 'claude') {
        return { success: false };
      }
      return grantClaudeToolPermission(suggestion.entry);
    },
    [provider]
  );

  // Filter permission requests to only show those for the current session
  const currentViewSessionId = selectedSession?.id || currentSessionId;
  const pendingSessionId = pendingViewSessionRef?.current?.sessionId;

  const currentSessionRequests = (pendingPermissionRequests ?? []).filter(
    (req: PermissionRequest) =>
      // AskUserQuestion is rendered inline within the chat message, not in the permission banner
      req.toolName !== 'AskUserQuestion' &&
      (req.sessionId === currentViewSessionId ||
        (!req.sessionId && !currentViewSessionId) ||
        // Show unscoped permission requests ONLY when we're actively loading a pending new session.
        // This handles the race where a permission request arrives before the session ID is captured,
        // but restricts it to the pending session to avoid cross-session leakage.
        (!req.sessionId && isLoading && pendingSessionId) ||
        // Also show permission requests for the pending session (race condition: sessionId captured
        // in pendingViewSessionRef but React state currentSessionId hasn't updated yet)
        (pendingSessionId && req.sessionId === pendingSessionId))
  );

  if (currentSessionRequests.length === 0) {
    return null;
  }

  return (
    <div className="mb-3 space-y-2">
      {currentSessionRequests.map((request: PermissionRequest) => (
        <PermissionCard
          key={request.requestId}
          request={request}
          currentSessionRequests={currentSessionRequests}
          handlePermissionDecision={handlePermissionDecision}
          handleGrantToolPermission={handleGrantToolPermission}
          t={t}
        />
      ))}
    </div>
  );
};

export default React.memo(PermissionBanner);
