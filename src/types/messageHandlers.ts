/**
 * Message Handler Type Definitions
 *
 * This file defines TypeScript interfaces for WebSocket message handlers,
 * message types, and handler dependencies.
 */

import type { WebSocketMessage } from '../utils/websocket';

// ============================================================================
// WebSocket Message Types
// ============================================================================

/**
 * Base WebSocket message structure
 */
export interface BaseMessage extends WebSocketMessage {
  type: string;
  sessionId?: string;
  data?: any;
  error?: string;
  timestamp?: number;
  _receivedAt?: number;
}

/**
 * Claude message types
 */
export interface ClaudeMessage extends BaseMessage {
  type:
    | 'claude-response'
    | 'claude-complete'
    | 'claude-error'
    | 'claude-permission-request'
    | 'claude-permission-response';
  data?: {
    type?: string;
    content?: string;
    toolUse?: {
      name: string;
      id: string;
      input: any;
    };
    toolResult?: {
      toolUseId: string;
      content: string;
      isError?: boolean;
    };
    thinking?: {
      content: string;
    };
    sessionId?: string;
    aborted?: boolean;
  };
}

/**
 * Cursor message types
 */
export interface CursorMessage extends BaseMessage {
  type:
    | 'cursor-system'
    | 'cursor-user'
    | 'cursor-tool-use'
    | 'cursor-error'
    | 'cursor-result'
    | 'cursor-output';
  data?: {
    type?: string;
    subtype?: string;
    session_id?: string;
    result?: string | any;
    is_error?: boolean;
  };
  tool?: string;
  input?: string;
  viewSessionId?: string;
  isSystemInit?: boolean;
}

/**
 * Codex message types
 */
export interface CodexMessage extends BaseMessage {
  type: 'codex-response' | 'codex-complete' | 'codex-error';
  actualSessionId?: string;
  data?: {
    type?: string;
    itemType?: string;
    status?: string;
    message?: {
      content: string;
    };
    command?: string;
    output?: string;
    exitCode?: number;
    changes?: Array<{
      kind: string;
      path: string;
    }>;
    server?: string;
    tool?: string;
    arguments?: any;
    result?: any;
    error?: {
      message: string;
    };
  };
}

/**
 * System message types
 */
export interface SystemMessage extends BaseMessage {
  type: 'user-message' | 'session-created' | 'token-budget' | 'projects_updated';
  content?: string;
  timestamp?: number;
  data?: {
    sessionId?: string;
    messageCount?: number;
    [key: string]: any;
  };
}

/**
 * Union type for all message types
 */
export type WebSocketMessageType = ClaudeMessage | CursorMessage | CodexMessage | SystemMessage;

// ============================================================================
// Chat Message Types
// ============================================================================

/**
 * Chat message structure used in the UI
 */
export interface ChatMessage {
  type: 'user' | 'assistant' | 'error' | 'system';
  content: string;
  timestamp: Date;
  isToolUse?: boolean;
  isThinking?: boolean;
  isStreaming?: boolean;
  toolName?: string;
  toolInput?: string;
  toolResult?: string | null;
  exitCode?: number;
}

/**
 * Token budget information
 */
export interface TokenBudget {
  used: number;
  limit: number;
  remaining: number;
}

/**
 * Permission request structure
 */
export interface PermissionRequest {
  id: string;
  sessionId?: string;
  toolName: string;
  toolInput: any;
  timestamp: Date;
  status: 'pending' | 'approved' | 'denied';
}

// ============================================================================
// Handler Dependencies
// ============================================================================

/**
 * All dependencies required by message handlers
 */
export interface MessageHandlerDeps {
  // State setters
  setChatMessages: (updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  setIsLoading: (loading: boolean) => void;
  setCanAbortSession: (canAbort: boolean) => void;
  setClaudeStatus: (status: string | null) => void;
  setCurrentSessionId: (sessionId: string | null) => void;
  setIsSystemSessionChange: (isSystemChange: boolean) => void;
  setTokenBudget: (budget: TokenBudget) => void;
  setStreamingMessage: (message: string) => void;
  setStreamingThinking: (thinking: string) => void;
  setPendingPermissionRequests: (
    updater: (prev: PermissionRequest[]) => PermissionRequest[]
  ) => void;
  setShowPermissionBanner: (show: boolean) => void;

  // Current state
  currentSessionId: string | null;
  activeViewSessionId: string | null;
  isLoading: boolean;
  autoReloadOnExternal: boolean;
  chatMessages: ChatMessage[];
  selectedProject: any | null;
  provider: 'claude' | 'cursor' | 'codex';

  // Refs
  pendingViewSessionRef: { current: { sessionId?: string } };
  isSystemSessionChangeRef: { current: boolean };
  streamBufferRef: { current: string };
  streamTimerRef: { current: NodeJS.Timeout | null };
  scrollContainerRef: { current: HTMLElement | null };

  // Callback functions
  onSessionInactive?: (sessionId: string) => void;
  onSessionNotProcessing?: (sessionId: string) => void;
  onNavigateToSession?: (sessionId: string) => void;
  onReplaceTemporarySession?: (sessionId: string) => void;
  onProjectsUpdated?: (data: any) => void;

  // Utility functions
  authenticatedFetch: (url: string, options?: RequestInit) => Promise<Response>;
  decodeHtmlEntities: (text: string) => string;
  safeJsonParse: (text: string) => any;
  loadSessionMessages: (
    projectName: string,
    sessionId: string,
    loadMore?: boolean,
    provider?: string
  ) => Promise<any[]>;
  loadCursorSessionMessages: (
    params: { projectPath: string; sessionId: string },
    silent?: boolean
  ) => Promise<any[]>;

  // Scroll functions
  autoScrollToBottom: boolean;
  isNearBottom: () => boolean;
  scrollToBottom: () => void;
}

/**
 * Message handler function type
 */
export type MessageHandler = (message: WebSocketMessageType, deps: MessageHandlerDeps) => void;

/**
 * Message router function type
 */
export type MessageRouter = (message: WebSocketMessageType) => void;
