/**
 * WebSocket message handlers factory
 * Routes messages using the WsEvent contract
 */

import { handleWsEvent } from '@/handlers/messageHandlers/contractEventHandler';

import type { MessageHandlerDeps, MessageRouter } from '@/types/messageHandlers';
import type { InboundWsEventWithMeta } from '@/utils/websocket';

/**
 * Creates a message handler with all required dependencies
 * Routes messages to contract event handler or system message handler
 * @param deps - Dependencies object containing all setters and state
 * @returns Message handler function
 */
export function createMessageHandler(deps: MessageHandlerDeps): MessageRouter {
  return (latestMessage: InboundWsEventWithMeta): void => {
    return handleWsEvent(latestMessage, deps);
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
