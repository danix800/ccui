/**
 * WebSocket message handlers factory
 * Handles all WebSocket message types from different providers
 */

import { handleClaudeMessages } from './claudeMessageHandler';
import { handleCursorMessages } from './cursorMessageHandler';
import { handleCodexMessages } from './codexMessageHandler';
import { handleSystemMessages } from './systemMessageHandler';

/**
 * Creates a message handler with all required dependencies
 * @param {Object} deps - Dependencies object containing all setters and state
 * @returns {Function} Message handler function
 */
export function createMessageHandler(deps) {
  return (latestMessage) => {
    const { type } = latestMessage;

    // Route to appropriate handler based on message type prefix
    if (type.startsWith('claude-')) {
      return handleClaudeMessages(latestMessage, deps);
    } else if (type.startsWith('cursor-')) {
      return handleCursorMessages(latestMessage, deps);
    } else if (type.startsWith('codex-')) {
      return handleCodexMessages(latestMessage, deps);
    } else {
      // System messages (user-message, session-created, token-budget, projects_updated)
      return handleSystemMessages(latestMessage, deps);
    }
  };
}

/**
 * Dependencies required by message handlers
 * @typedef {Object} MessageHandlerDeps
 * @property {Function} setChatMessages - Update chat messages
 * @property {Function} setIsLoading - Set loading state
 * @property {Function} setCanAbortSession - Set abort capability
 * @property {Function} setPendingPermissionRequests - Set permission requests
 * @property {Function} setCurrentSessionId - Update current session ID
 * @property {Function} setIsSystemSessionChange - Mark system session change
 * @property {Function} setSelectedSession - Update selected session
 * @property {Function} setTokenBudget - Update token budget
 * @property {Function} setStreamingMessage - Update streaming message
 * @property {Function} setStreamingThinking - Update thinking state
 * @property {string} currentSessionId - Current active session ID
 * @property {string} activeViewSessionId - Active view session ID
 * @property {Object} pendingViewSessionRef - Pending view session ref
 * @property {Object} isSystemSessionChangeRef - System change ref
 * @property {Function} onReplaceTemporarySession - Replace temporary session callback
 * @property {Function} onProjectsUpdated - Projects updated callback
 * @property {string} provider - Current provider (claude/cursor/codex)
 * @property {Object} selectedSession - Currently selected session
 * @property {Function} authenticatedFetch - Authenticated fetch function
 * @property {Function} setShowPermissionBanner - Show permission banner
 * @property {Function} decodeHtmlEntities - HTML entity decoder
 * @property {Function} safeJsonParse - Safe JSON parser
 * @property {Object} autoReloadOnExternal - Auto-reload setting
 * @property {Array} chatMessages - Current chat messages
 * @property {Function} loadSessionMessages - Load Claude session messages
 * @property {Function} loadCursorSessionMessages - Load Cursor session messages
 * @property {boolean} autoScrollToBottom - Auto-scroll setting
 * @property {Object} scrollContainerRef - Scroll container ref
 * @property {Function} isNearBottom - Check if near bottom
 * @property {Function} scrollToBottom - Scroll to bottom function
 */