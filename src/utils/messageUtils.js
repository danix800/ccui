import { safeJsonParse } from '../lib/utils.js';
import { safeLocalStorage } from './storageManager.js';

// Constants
const CLAUDE_SETTINGS_KEY = 'claude-settings';

/**
 * Format "Claude AI usage limit reached|<epoch>" into a local time string
 * @param {string} text - Text containing usage limit timestamp
 * @returns {string} Formatted text with local time
 */
export function formatUsageLimitText(text) {
  try {
    if (typeof text !== 'string') return text;
    return text.replace(/Claude AI usage limit reached\|(\d{10,13})/g, (match, ts) => {
      let timestampMs = parseInt(ts, 10);
      if (!Number.isFinite(timestampMs)) return match;
      if (timestampMs < 1e12) timestampMs *= 1000; // seconds → ms
      const reset = new Date(timestampMs);

      // Time HH:mm in local time
      const timeStr = new Intl.DateTimeFormat(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(reset);

      // Get user's local timezone abbreviation
      const formatter = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' });
      const parts = formatter.formatToParts(reset);
      const tz = parts.find(p => p.type === 'timeZoneName')?.value || '';

      return `Claude AI usage limit reached. Resets at ${timeStr} ${tz}`;
    });
  } catch {
    return text;
  }
}

/**
 * Get Claude settings from localStorage
 * @returns {Object} Claude settings object
 */
export function getClaudeSettings() {
  const raw = safeLocalStorage.getItem(CLAUDE_SETTINGS_KEY);
  if (!raw) {
    return {
      allowedTools: [],
      disallowedTools: [],
      skipPermissions: false,
      projectSortOrder: 'name'
    };
  }

  try {
    const parsed = JSON.parse(raw);
    return {
      ...parsed,
      allowedTools: Array.isArray(parsed.allowedTools) ? parsed.allowedTools : [],
      disallowedTools: Array.isArray(parsed.disallowedTools) ? parsed.disallowedTools : [],
      skipPermissions: Boolean(parsed.skipPermissions),
      projectSortOrder: parsed.projectSortOrder || 'name'
    };
  } catch {
    return {
      allowedTools: [],
      disallowedTools: [],
      skipPermissions: false,
      projectSortOrder: 'name'
    };
  }
}

/**
 * Build Claude tool permission entry
 * @param {string} toolName - Name of the tool
 * @param {string} toolInput - Tool input parameters
 * @returns {string|null} Permission entry string
 */
export function buildClaudeToolPermissionEntry(toolName, toolInput) {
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

/**
 * Get Claude permission suggestion for a message
 * @param {Object} message - Message object
 * @param {string} provider - Provider name
 * @returns {Object|null} Permission suggestion object
 */
export function getClaudePermissionSuggestion(message, provider) {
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
  const isPermissionError = permissionErrorPatterns.some(pattern => pattern.test(errorContent));
  if (!isPermissionError) return null;

  const toolName = message?.toolName;
  const entry = buildClaudeToolPermissionEntry(toolName, message.toolInput);

  if (!entry) return null;

  const settings = getClaudeSettings();
  const isAllowed = settings.allowedTools.includes(entry);
  return { toolName, entry, isAllowed };
}