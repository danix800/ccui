/**
 * Claude message handlers dispatcher
 * Routes claude-* message types to their respective handlers
 */

// Import individual handlers
import { handleClaudeComplete } from './claude/completeHandler';
import { handleClaudeError } from './claude/errorHandler';
import { handleClaudeInteractivePrompt } from './claude/interactivePromptHandler';
import { handleClaudeOutput } from './claude/outputHandler';
import { handleClaudePermissionRequest } from './claude/permissionRequestHandler';
import {
  handleClaudePermissionApproved,
  handleClaudePermissionDenied,
  handleClaudePermissionTimeoutFallback,
  handleClaudePermissionCancelled,
} from './claude/permissionResponseHandlers';
import { handleClaudeResponse } from './claude/responseHandler';
import { handleClaudeStatus } from './claude/statusHandler';

interface WebSocketMessage {
  sessionId?: string;
  type: string;
  data?: any;
  isSystemInit?: boolean;
  viewSessionId?: string;
  [key: string]: any;
}

interface ClaudeHandlerDeps {
  // Common interface that includes all properties needed by various Claude handlers
  activeViewSessionId?: string;
  setChatMessages: React.Dispatch<React.SetStateAction<any[]>>;
  setIsLoading: (loading: boolean) => void;
  setCanAbortSession: (canAbort: boolean) => void;
  setPendingPermissionRequests: React.Dispatch<React.SetStateAction<any[]>>;
  setClaudeStatus?: (status: any) => void;
  setCurrentSessionId: (sessionId: string) => void;
  setIsSystemSessionChange: (isChange: boolean) => void;
  currentSessionId: string | null;
  isSystemSessionChangeRef: React.MutableRefObject<boolean>;
  onNavigateToSession?: (sessionId: string) => void;
  onSessionNotProcessing?: (sessionId: string) => void;
  decodeHtmlEntities: (text: string) => string;
  streamBufferRef: React.MutableRefObject<string>;
  streamTimerRef: React.MutableRefObject<NodeJS.Timeout | null>;
  setStreamingMessage: (message: string) => void;
  setStreamingThinking: (thinking: string) => void;
  setShowPermissionBanner: (show: boolean) => void;
  provider: string;
  selectedSession: any;
  [key: string]: any;
}

/**
 * Main dispatcher for all claude message types
 */
export function handleClaudeMessages(
  latestMessage: WebSocketMessage,
  deps: ClaudeHandlerDeps
): void {
  // Server/SDK messages may be shaped as:
  // - { type: 'system', subtype: 'init', session_id: ... }   (no `message`)
  // - { type: 'message', message: { role, content: [...] } } (nested `message`)
  // Normalize so downstream handlers can rely on `messageData.content` / `messageData.role`.
  const messageData =
    latestMessage.data &&
    typeof latestMessage.data === 'object' &&
    'message' in (latestMessage.data as Record<string, unknown>) &&
    (latestMessage.data as Record<string, unknown>).message &&
    typeof (latestMessage.data as Record<string, unknown>).message === 'object'
      ? ((latestMessage.data as Record<string, unknown>).message as any)
      : latestMessage.data;
  const isSystemInitForView =
    (latestMessage.isSystemInit ?? false) &&
    latestMessage.viewSessionId === deps.activeViewSessionId;

  // Dispatch to appropriate handler based on message type
  switch (latestMessage.type) {
    case 'claude-response':
      handleClaudeResponse(latestMessage, messageData, isSystemInitForView, deps);
      break;

    case 'claude-output':
      handleClaudeOutput(latestMessage, deps);
      break;

    case 'claude-interactive-prompt':
      handleClaudeInteractivePrompt(latestMessage, deps);
      break;

    case 'claude-permission-request':
      handleClaudePermissionRequest(latestMessage, deps);
      break;

    case 'claude-permission-approved':
      handleClaudePermissionApproved(latestMessage, deps);
      break;

    case 'claude-permission-denied':
      handleClaudePermissionDenied(latestMessage, deps);
      break;

    case 'claude-permission-timeout-fallback':
      handleClaudePermissionTimeoutFallback(latestMessage, deps);
      break;

    case 'claude-permission-cancelled':
      handleClaudePermissionCancelled(latestMessage, deps);
      break;

    case 'claude-error':
      handleClaudeError(latestMessage, deps);
      break;

    case 'claude-complete':
      handleClaudeComplete(latestMessage, deps);
      break;

    case 'claude-status':
      handleClaudeStatus(latestMessage, deps);
      break;

    default:
      console.warn('Unknown claude message type:', latestMessage.type);
  }
}
