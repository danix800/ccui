import { parseJsonOrNull } from '../utils/jsonUtils';

import { safeLocalStorage } from './storageManager';

import type { UnknownRecord } from '../../shared/models/core/common.js';

// Constants
const CLAUDE_SETTINGS_KEY = 'claude-settings';

/**
 * Claude settings interface
 */
export interface ClaudeSettings {
  allowedTools: string[];
  disallowedTools: string[];
  skipPermissions: boolean;
  projectSortOrder: 'name' | 'recent' | 'starred';
}

/**
 * Message with tool result
 */
export type MessageWithToolResult = {
  toolResult?: {
    isError?: boolean;
    content?: string;
  };
  toolName?: string;
  toolInput?: string | unknown;
} & UnknownRecord;

/**
 * Permission suggestion
 */
export interface PermissionSuggestion {
  toolName: string;
  entry: string;
  isAllowed: boolean;
}

/**
 * Format "Claude AI usage limit reached|<epoch>" into a local time string
 * @param text - Text containing usage limit timestamp
 * @returns Formatted text with local time
 */
export function formatUsageLimitText(text: unknown): string {
  try {
    if (typeof text !== 'string') {
      // Convert non-string inputs to strings to prevent crashes
      if (text === null || text === undefined) return '';
      if (typeof text === 'object') {
        try {
          return JSON.stringify(text, null, 2);
        } catch {
          return '[Object]';
        }
      }
      return String(text);
    }
    return text.replace(
      /Claude AI usage limit reached\|(\d{10,13})/g,
      (match: string, ts: string) => {
        let timestampMs = parseInt(ts, 10);
        if (!Number.isFinite(timestampMs)) return match;
        if (timestampMs < 1e12) timestampMs *= 1000; // seconds → ms
        const reset = new Date(timestampMs);

        // Time HH:mm in local time
        const timeStr = new Intl.DateTimeFormat(undefined, {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(reset);

        // Get user's local timezone abbreviation
        const formatter = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' });
        const parts = formatter.formatToParts(reset);
        const tz = parts.find((p) => p.type === 'timeZoneName')?.value || '';

        return `Claude AI usage limit reached. Resets at ${timeStr} ${tz}`;
      }
    );
  } catch {
    return typeof text === 'string' ? text : '';
  }
}

/**
 * Get Claude settings from localStorage
 * @returns Claude settings object
 */
export function getClaudeSettings(): ClaudeSettings {
  const raw = safeLocalStorage.getItem(CLAUDE_SETTINGS_KEY);
  if (!raw) {
    return {
      allowedTools: [],
      disallowedTools: [],
      skipPermissions: false,
      projectSortOrder: 'name',
    };
  }

  try {
    const parsed = JSON.parse(raw);
    return {
      ...parsed,
      allowedTools: Array.isArray(parsed.allowedTools) ? parsed.allowedTools : [],
      disallowedTools: Array.isArray(parsed.disallowedTools) ? parsed.disallowedTools : [],
      skipPermissions: Boolean(parsed.skipPermissions),
      projectSortOrder: parsed.projectSortOrder || 'name',
    };
  } catch {
    return {
      allowedTools: [],
      disallowedTools: [],
      skipPermissions: false,
      projectSortOrder: 'name',
    };
  }
}

/**
 * Build Claude tool permission entry
 * @param toolName - Name of the tool
 * @param toolInput - Tool input parameters
 * @returns Permission entry string
 */
export function buildClaudeToolPermissionEntry(
  toolName: string | undefined,
  toolInput?: string | unknown
): string | null {
  if (!toolName) return null;
  if (toolName !== 'Bash') return toolName;

  const parsed = typeof toolInput === 'string' ? parseJsonOrNull(toolInput) : toolInput;
  const command =
    typeof parsed === 'object' &&
    parsed !== null &&
    'command' in parsed &&
    typeof (parsed as { command?: unknown }).command === 'string'
      ? (parsed as { command: string }).command.trim()
      : '';
  if (!command) return toolName;

  const tokens = command.split(/\s+/);
  if (tokens.length === 0) return toolName;

  // For Bash, allow the command family instead of every Bash invocation.
  if (tokens[0] === 'git' && tokens[1]) {
    return `Bash(${tokens[0]} ${tokens[1]}:*)`;
  }
  return `Bash(${tokens[0]}:*)`;
}

/**
 * Get Claude permission suggestion for a message
 * @param message - Message object
 * @param provider - Provider name
 * @returns Permission suggestion object
 */
export function getClaudePermissionSuggestion(
  message: MessageWithToolResult,
  provider: string
): PermissionSuggestion | null {
  if (provider !== 'claude') return null;
  if (!message?.toolResult?.isError) return null;

  // Only show permission suggestion for permission-related errors
  // (timeout, rejected, denied, not allowed, etc.)
  const errorContent = message?.toolResult?.content || '';
  const permissionErrorPatterns = [
    /permission/i,
    /AbortError/i,
    /timed?\s*out/i,
    /rejected/i,
    /denied/i,
    /not\s+allowed/i,
    /user\s+(cancelled|canceled|refused)/i,
  ];
  const isPermissionError = permissionErrorPatterns.some((pattern) => pattern.test(errorContent));
  if (!isPermissionError) return null;

  const toolName = message?.toolName;
  const entry = buildClaudeToolPermissionEntry(toolName, message.toolInput);

  if (!entry) return null;

  const settings = getClaudeSettings();
  const isAllowed = settings.allowedTools.includes(entry);
  return { toolName: toolName || '', entry, isAllowed };
}
