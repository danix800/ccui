/**
 * Chat feature type definitions
 * Provides typed interfaces for chat components and hooks
 */

import type { UnifiedImage } from '@/hooks/useImageOperations';
import type {
  Message,
  SessionListItem,
  ProjectViewModel,
  ChatMessage,
  PermissionRequest,
  StreamingMessage,
  StreamingThinking,
  WsEvent,
} from '@shared/models';
import type { UnknownRecord } from '@shared/models/core/common';

// Token budget for AI sessions
export type TokenBudget =
  | ({
      used?: number;
      total?: number;
      inputTokens?: number;
      outputTokens?: number;
      cacheReadTokens?: number;
      cacheCreationTokens?: number;
      totalTokens?: number;
      model?: string;
      costUsd?: number;
    } & UnknownRecord)
  | null;

// WebSocket message from server
export type InboundWsEvent = WsEvent;

// Pending session waiting to be activated.
// Matches v1-baseline behavior: we start a "pending view" when the user sends the first
// message in a brand-new chat (no session selected yet), then later attach the real
// sessionId once we receive `session.created` / system init traffic.
export interface PendingViewSession {
  sessionId: string | null;
  startedAt: number;
}

// File open handler parameters
export interface FileOpenParams {
  filePath: string;
  diffInfo?: {
    oldContent: string;
    newContent: string;
  };
  imageList?: UnifiedImage[];
}

// Chat interface props types
export interface ChatInterfaceProps {
  messages: ChatMessage[];
  selectedSession: SessionListItem | null;
  selectedProject: ProjectViewModel | null;
  onFileOpen: (params: FileOpenParams) => void;
  onTaskClick?: (taskId: string) => void;
  onPreviewImage?: (image: { data: string; mediaType: string }) => void;
  externalMessageUpdate?: ChatMessage | null;
  scrollContainerRef: React.RefObject<HTMLDivElement>;
  isAtBottom: boolean;
  streamingMessage: StreamingMessage | null;
  streamingThinking: StreamingThinking | null;
  pendingPermissionRequests: PermissionRequest[];
  onGrantToolPermission: (requestId: string, grant: boolean) => void;
}

// Message handler dependencies
export interface MessageHandlerDeps {
  chatMessages: ChatMessage[];
  setChatMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  setStreamingMessage: React.Dispatch<React.SetStateAction<StreamingMessage | null>>;
  setStreamingThinking: React.Dispatch<React.SetStateAction<StreamingThinking | null>>;
  setPendingPermissionRequests: React.Dispatch<React.SetStateAction<PermissionRequest[]>>;
  setTokenBudget: ((budget: TokenBudget) => void) | null;
  currentSessionId: string | null;
  selectedSession: SessionListItem | null;
  selectedProject: ProjectViewModel | null;
  processingSessions: Set<string> | null;
  setProcessingSessions: React.Dispatch<React.SetStateAction<Set<string>>> | null;
  pendingViewSessionRef: React.MutableRefObject<PendingViewSession | null>;
  setActiveView: React.Dispatch<React.SetStateAction<string | null>> | null;
  onReplaceTemporarySession?: (oldId: string, newId: string) => void;
  loadSessionMessages: (projectName: string, sessionId: string) => Promise<Message[]>;
  loadCursorSessionMessages: (projectPath: string, sessionId: string) => Promise<Message[]>;
  provider?: string;
  updateSessions?: () => void;
  isNearBottom: () => boolean;
}

// Safe JSON parse result
export type SafeJsonResult<T = unknown> =
  | { success: true; data: T }
  | { success: false; error: Error };
