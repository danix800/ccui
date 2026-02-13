/**
 * Message Handler Type Definitions
 *
 * This file defines TypeScript interfaces for WebSocket message handlers,
 * message types, and handler dependencies. After Milestone 5 refactoring,
 * most messages use the WsEvent contract, with only system messages handled separately.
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
  data?: unknown;
  error?: string;
  timestamp?: number;
  _receivedAt?: number;
}

/**
 * System message types (not covered by WsEvent contract yet)
 */
export interface SystemMessage extends BaseMessage {
  type: 'user-message' | 'session-created';
  content?: string;
  timestamp?: number;
  data?: {
    sessionId?: string;
    messageCount?: number;
    extra?: Record<string, unknown>;
  };
}

/**
 * Union type for all message types handled by legacy routers
 * Most messages now use WsEvent contract via contractEventHandler
 * BaseMessage is included to handle general WsMessages from useMessageProcessor
 */
export type WebSocketMessageType = SystemMessage | BaseMessage;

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
  toolId?: string;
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
  toolInput: unknown;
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
  selectedProject: unknown | null;
  provider: 'claude' | 'cursor' | 'codex';
  activeSessions?: Set<string>;
  selectedSession?: unknown | null;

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
  onProjectsUpdated?: (data: unknown) => void;
  setLoadingProgress?: (progress: unknown | null) => void;
  setExternalMessageUpdate?: (updater: (prev: number) => number) => void;
  updateProjectsFromWebSocket?: (
    projects: unknown[],
    selectedProject: unknown | null,
    selectedSession: unknown | null,
    activeSessions: Set<string>
  ) => void;

  // Utility functions
  authenticatedFetch: (url: string, options?: RequestInit) => Promise<Response>;
  decodeHtmlEntities: (text: string) => string;
  safeJsonParse: (text: string) => unknown;
  loadSessionMessages: (
    projectName: string,
    sessionId: string,
    loadMore?: boolean,
    provider?: string
  ) => Promise<unknown[]>;
  loadCursorSessionMessages: (
    params: { projectPath: string; sessionId: string },
    silent?: boolean
  ) => Promise<unknown[]>;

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
