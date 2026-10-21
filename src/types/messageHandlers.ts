/**
 * Message Handler Type Definitions
 *
 * This file defines TypeScript interfaces for WebSocket message handlers and dependencies.
 * The runtime WebSocket boundary is validated into the WsEvent contract in `src/utils/websocket.ts`.
 */

import type { LoadingProgress } from '@/types/loading-progress';
import type { AppChatMessage } from '@/types/ui-message';
import type { RawMessage } from '@/utils/messageConverter';
import type { InboundWsEventWithMeta } from '@/utils/websocket';
import type { ProjectViewModel, SessionListItem } from '@shared/models';

export interface ProjectsUpdatedPayload {
  projects?: ProjectViewModel[];
  changedFile?: string;
}

/**
 * Token budget information
 */
export interface TokenBudget {
  used: number;
  total: number;
  remaining: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
  model?: string;
  costUsd?: number;
}

/**
 * Response metrics data from a completed query
 */
export interface ResponseMetrics {
  ttftMs: number;
  tps: number;
  totalLatencyMs: number;
}

/**
 * Permission request structure
 */
export interface PermissionRequest {
  requestId: string;
  sessionId?: string;
  toolName: string;
  input?: unknown;
  createdAt?: string;
  updatedAt?: string;
}

// ============================================================================
// Handler Dependencies
// ============================================================================

/**
 * All dependencies required by message handlers
 */
export interface MessageHandlerDeps {
  // State setters
  setChatMessages: (updater: (prev: AppChatMessage[]) => AppChatMessage[]) => void;
  setIsLoading: (loading: boolean) => void;
  setCanAbortSession: (canAbort: boolean) => void;
  setClaudeStatus: (status: string | null) => void;
  setIsCompacting: (isCompacting: boolean) => void;
  setCurrentSessionId: (sessionId: string | null) => void;
  setIsSystemSessionChange: (isSystemChange: boolean) => void;
  setTokenBudget: (budget: TokenBudget | null) => void;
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
  chatMessages: AppChatMessage[];
  selectedProject: ProjectViewModel | null;
  provider: 'claude' | 'cursor' | 'codex' | 'opencode' | 'dsh';
  activeSessions?: Set<string>;
  selectedSession?: SessionListItem | null;

  // Refs
  pendingViewSessionRef: { current: { sessionId?: string | null } | null };
  isSystemSessionChangeRef: { current: boolean };
  streamBufferRef: { current: string };
  streamTimerRef: { current: ReturnType<typeof setTimeout> | null };
  scrollContainerRef: { current: HTMLElement | null };

  // Callback functions
  onSessionInactive?: (sessionId: string) => void;
  onSessionNotProcessing?: (sessionId: string) => void;
  onNavigateToSession?: (sessionId: string) => void;
  onReplaceTemporarySession?: (tempSessionId: string, realSessionId: string) => void;
  onProjectsUpdated?: (data: ProjectsUpdatedPayload) => void;
  // Legacy UI view-model derived from `WsEvent` (`type: 'system.progress'`) in the contract handler.
  setLoadingProgress?: (progress: LoadingProgress | null) => void;
  setExternalMessageUpdate?: (updater: (prev: number) => number) => void;
  onResponseMetrics?: (sessionId: string, metrics: ResponseMetrics) => void;
  updateProjectsFromWebSocket?: (
    projects: ProjectViewModel[],
    selectedProject: ProjectViewModel | null,
    selectedSession: SessionListItem | null,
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
  ) => Promise<RawMessage[]>;
  loadCursorSessionMessages: (
    projectPath: string,
    sessionId: string,
    silent?: boolean
  ) => Promise<RawMessage[]>;

  // Scroll functions
  autoScrollToBottom: boolean;
  isNearBottom: () => boolean;
  scrollToBottom: () => void;
}

/**
 * Message handler function type
 */
export type MessageHandler = (message: InboundWsEventWithMeta, deps: MessageHandlerDeps) => void;

/**
 * Message router function type
 */
export type MessageRouter = (message: InboundWsEventWithMeta) => void;
