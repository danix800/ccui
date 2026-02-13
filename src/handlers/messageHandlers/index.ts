/**
 * WebSocket message handlers factory
 * Routes messages using the new WsEvent contract with fallback for system messages
 */

import { safeParseWsEvent } from '../../../shared/models/ws/validators';

import { handleWsEvent } from './contractEventHandler';
import { handleSystemMessages } from './systemMessageHandler';

// Import contract validation

import type {
  WebSocketMessageType,
  MessageHandlerDeps,
  MessageRouter,
} from '../../types/messageHandlers';

/**
 * Creates a message handler with all required dependencies
 * Routes messages to contract event handler or system message handler
 * @param deps - Dependencies object containing all setters and state
 * @returns Message handler function
 */
export function createMessageHandler(deps: MessageHandlerDeps): MessageRouter {
  return (latestMessage: WebSocketMessageType): void => {
    // Try to parse as WsEvent (new contract) first
    const contractParseResult = safeParseWsEvent(latestMessage);

    if (contractParseResult.success) {
      console.log('[CONTRACT] Using contract router for:', contractParseResult.data.type);
      // Use new contract router
      return handleWsEvent(contractParseResult.data, deps);
    }

    // Contract parsing failed - check if it's a system message we still handle
    console.log('[SYSTEM] Contract parsing failed, checking system messages');

    const { type } = latestMessage;

    // Legacy events that have contract equivalents should be ignored
    // These events are transformed by server-side adapters to contract events
    // Some claude-response events may not have contract equivalents (e.g., certain streaming types)
    // but we ignore them here as they're handled by the contract events when available
    const legacyEventsWithContractEquivalents = [
      'session-status', // -> session.status
      'session-aborted', // -> session.status
      'projects-updated', // -> projects.updated
      'projects_updated', // -> projects.updated (underscore variant)
      'claude-response', // -> chat.delta, chat.tool_call, chat.tool_result
      'claude-complete', // -> session.status
      'claude-error', // -> error
      'token-budget', // -> token.budget
      'loading_progress', // -> system.progress
      // Add more legacy events here as they get contract equivalents
    ];

    if (legacyEventsWithContractEquivalents.includes(type as string)) {
      console.log('[LEGACY] Ignoring legacy event (contract equivalent available):', type);
      return;
    }

    // Only handle specific system messages not covered by contract yet
    if (type === 'user-message' || type === 'session-created') {
      return handleSystemMessages(latestMessage as any, deps);
    }

    // Unknown message type
    console.warn('[UNKNOWN] Unhandled message type:', type, latestMessage);
  };
}

/**
 * Dependencies required by message handlers
 * @typedef MessageHandlerDeps
 * @property setChatMessages - Update chat messages
 * @property setIsLoading - Set loading state
 * @property setCanAbortSession - Set abort capability
 * @property setPendingPermissionRequests - Set permission requests
 * @property setCurrentSessionId - Update current session ID
 * @property setIsSystemSessionChange - Mark system session change
 * @property setTokenBudget - Update token budget
 * @property setStreamingMessage - Update streaming message
 * @property setStreamingThinking - Update thinking state
 * @property currentSessionId - Current active session ID
 * @property activeViewSessionId - Active view session ID
 * @property pendingViewSessionRef - Pending view session ref
 * @property isSystemSessionChangeRef - System change ref
 * @property onReplaceTemporarySession - Replace temporary session callback
 * @property onProjectsUpdated - Projects updated callback
 * @property provider - Current provider (claude/cursor/codex)
 * @property selectedSession - Currently selected session
 * @property authenticatedFetch - Authenticated fetch function
 * @property setShowPermissionBanner - Show permission banner
 * @property decodeHtmlEntities - HTML entity decoder
 * @property safeJsonParse - Safe JSON parser
 * @property autoReloadOnExternal - Auto-reload setting
 * @property chatMessages - Current chat messages
 * @property loadSessionMessages - Load Claude session messages
 * @property loadCursorSessionMessages - Load Cursor session messages
 * @property autoScrollToBottom - Auto-scroll setting
 * @property scrollContainerRef - Scroll container ref
 * @property isNearBottom - Check if near bottom
 * @property scrollToBottom - Scroll to bottom function
 */
