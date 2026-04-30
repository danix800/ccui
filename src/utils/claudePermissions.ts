/**
 * claudePermissions.ts - Claude Code permission management utilities
 *
 * Handles tool permissions for Claude Code sessions including:
 * - Reading and writing permission settings to localStorage
 * - Building permission entries for different tool types
 * - Checking and granting tool permissions
 */

import { parseJsonOrNull } from '@/utils/jsonUtils';
import { safeLocalStorage } from '@/utils/storageManager';

import type { UnknownRecord } from '@shared/models/core/common';

export const CLAUDE_SETTINGS_KEY = 'claude-settings';

/**
 * Claude settings interface
 */
export interface ClaudeSettings {
  allowedTools: string[];
  disallowedTools: string[];
  skipPermissions: boolean;
  projectSortOrder: 'name' | 'recent' | 'starred';
  lastUpdated?: string;
}

/**
 * Tool input type for permission building
 */
export type ToolInput = { command?: string } & UnknownRecord;

/**
 * Message with tool result for permission checking
 */
export type MessageWithToolResult = {
  toolResult?: {
    isError?: boolean;
    content?: string;
  };
  toolName?: string;
  toolInput?: string | ToolInput;
} & UnknownRecord;

/**
 * Permission suggestion interface
 */
export interface PermissionSuggestion {
  toolName: string;
  entry: string;
  isAllowed: boolean;
}

/**
 * Grant permission result
 */
export interface GrantPermissionResult {
  success: boolean;
  alreadyAllowed?: boolean;
  updatedSettings?: ClaudeSettings;
}

/**
 * Get Claude settings from localStorage with defaults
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
 * Build a permission entry string for a tool
 * For Bash commands, creates family-based entries like "Bash(git commit:*)"
 * @param toolName - The tool name (e.g., "Bash", "Read", "Write")
 * @param toolInput - The tool input/parameters
 * @returns Permission entry string or null if invalid
 */
export function buildClaudeToolPermissionEntry(
  toolName: string | undefined,
  toolInput?: string | ToolInput
): string | null {
  if (!toolName) return null;

  // Facade tool: generate action-specific permission entry
  if (toolName === 'mcp__claude-code-ui__ccui_action') {
    const parsed =
      typeof toolInput === 'string' ? (parseJsonOrNull(toolInput) as ToolInput | null) : toolInput;
    const action = typeof parsed?.action === 'string' ? parsed.action : '';
    if (!action) return toolName;
    return `ccui_action(${action})`;
  }

  if (toolName !== 'Bash') return toolName;

  const parsed =
    typeof toolInput === 'string' ? (parseJsonOrNull(toolInput) as ToolInput | null) : toolInput;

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

/**
 * Format tool input for display in the permission banner
 * Does not sanitize/redact secrets; strictly for formatting
 * @param input - The tool input to format
 * @returns Formatted input string
 */
export function formatToolInputForDisplay(input: unknown): string {
  if (input === undefined || input === null) return '';
  if (typeof input === 'string') return input;
  try {
    return JSON.stringify(input, null, 2);
  } catch {
    return String(input);
  }
}

/**
 * Get permission suggestion for a message with a tool error
 * Only returns suggestion for permission-related errors
 * @param message - The message object with toolResult
 * @param provider - The provider ('claude', 'cursor', 'codex')
 * @returns Permission suggestion or null
 */
export function getClaudePermissionSuggestion(
  message: MessageWithToolResult,
  provider: 'claude' | 'cursor' | 'codex'
): PermissionSuggestion | null {
  if (provider !== 'claude') return null;
  if (!message?.toolResult?.isError) return null;

  // Only show permission suggestion for permission-related errors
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

/**
 * Grant permission for a tool entry
 * Adds to allowedTools and removes from disallowedTools
 * @param entry - The permission entry to grant
 * @returns Result object with success, alreadyAllowed, and updatedSettings
 */
export function grantClaudeToolPermission(entry: string): GrantPermissionResult {
  if (!entry) return { success: false };

  const settings = getClaudeSettings();
  const alreadyAllowed = settings.allowedTools.includes(entry);
  const nextAllowed = alreadyAllowed ? settings.allowedTools : [...settings.allowedTools, entry];
  const nextDisallowed = settings.disallowedTools.filter((tool) => tool !== entry);
  const updatedSettings: ClaudeSettings = {
    ...settings,
    allowedTools: nextAllowed,
    disallowedTools: nextDisallowed,
    lastUpdated: new Date().toISOString(),
  };

  safeLocalStorage.setItem(CLAUDE_SETTINGS_KEY, JSON.stringify(updatedSettings));
  return { success: true, alreadyAllowed, updatedSettings };
}
