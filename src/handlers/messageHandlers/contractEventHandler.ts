/**
 * Contract WebSocket Event Handler
 * Handles typed WsEvent messages using the new contract schema
 */

import type { WsEvent } from '../../../shared/models/ws/events';
import type { MessageHandlerDeps, TokenBudget } from '../../types/messageHandlers';

/**
 * Handle typed WsEvent messages and update UI state accordingly
 * Routes based on event.type using discriminated union
 */
export function handleWsEvent(event: WsEvent, deps: MessageHandlerDeps): void {
  // Log for debugging during development
  console.log('[CONTRACT] Handling WsEvent:', event.type, event);

  switch (event.type) {
    case 'chat.delta':
      handleChatDelta(event, deps);
      break;

    case 'chat.message':
      handleChatMessage(event, deps);
      break;

    case 'chat.tool_call':
      handleToolCall(event, deps);
      break;

    case 'chat.tool_result':
      handleToolResult(event, deps);
      break;

    case 'session.status':
      handleSessionStatus(event, deps);
      break;

    case 'token.budget':
      handleTokenBudget(event, deps);
      break;

    case 'projects.updated':
      handleProjectsUpdated(event, deps);
      break;

    case 'error':
      handleError(event, deps);
      break;

    case 'system.progress':
      handleSystemProgress(event, deps);
      break;

    default:
      // TypeScript exhaustiveness check - this should never happen
      console.warn('[CONTRACT] Unknown WsEvent type:', (event as any).type);
  }
}

/**
 * Handle streaming message deltas (text or thinking)
 */
function handleChatDelta(event: WsEvent & { type: 'chat.delta' }, deps: MessageHandlerDeps): void {
  const { setChatMessages, setStreamingMessage, setStreamingThinking } = deps;

  if (event.kind === 'thinking') {
    // Update thinking state for current streaming message
    setStreamingThinking(event.delta);
  } else {
    // Append delta to the streaming message content
    setChatMessages((prev) => {
      const updated = [...prev];
      const lastMessage = updated[updated.length - 1];

      // If last message is a streaming assistant message, append delta
      if (
        lastMessage &&
        lastMessage.type === 'assistant' &&
        lastMessage.isStreaming &&
        !lastMessage.isToolUse
      ) {
        lastMessage.content += event.delta;
        return updated;
      }

      // Otherwise, create a new streaming message
      updated.push({
        type: 'assistant',
        content: event.delta,
        timestamp: new Date(),
        isStreaming: true,
      });

      return updated;
    });

    // Update streaming message state
    setStreamingMessage(event.delta);
  }
}

/**
 * Handle complete messages
 */
function handleChatMessage(
  event: WsEvent & { type: 'chat.message' },
  deps: MessageHandlerDeps
): void {
  const { setChatMessages, setStreamingMessage } = deps;

  // Add complete message to chat
  setChatMessages((prev) => {
    const updated = [...prev];

    // If last message is streaming and same role, mark it complete instead of adding new
    const lastMessage = updated[updated.length - 1];
    if (
      lastMessage &&
      lastMessage.type === event.role &&
      lastMessage.isStreaming &&
      !lastMessage.isToolUse
    ) {
      lastMessage.content = event.content;
      lastMessage.isStreaming = false;
      return updated;
    }

    // Add new complete message
    updated.push({
      type: event.role === 'assistant' ? 'assistant' : event.role === 'user' ? 'user' : 'system',
      content: event.content,
      timestamp: new Date(),
      isStreaming: false,
    });

    return updated;
  });

  // Clear streaming state
  setStreamingMessage('');
}

/**
 * Handle tool call events
 */
function handleToolCall(
  event: WsEvent & { type: 'chat.tool_call' },
  deps: MessageHandlerDeps
): void {
  const { setChatMessages } = deps;

  setChatMessages((prev) => {
    const updated = [...prev];

    // Check if tool call already exists (avoid duplicates)
    const exists = updated.some((msg) => msg.isToolUse && msg.toolId === event.toolCallId);

    if (exists) {
      return prev;
    }

    // Add tool call message
    updated.push({
      type: 'assistant',
      content: '',
      timestamp: new Date(),
      isToolUse: true,
      toolName: event.toolName,
      toolInput:
        typeof event.input === 'string' ? event.input : JSON.stringify(event.input, null, 2),
      toolId: event.toolCallId,
      toolResult: null,
    });

    return updated;
  });
}

/**
 * Handle tool result events
 */
function handleToolResult(
  event: WsEvent & { type: 'chat.tool_result' },
  deps: MessageHandlerDeps
): void {
  const { setChatMessages } = deps;

  setChatMessages((prev) =>
    prev.map((msg) => {
      if (msg.isToolUse && msg.toolId === event.toolCallId) {
        return {
          ...msg,
          toolResult:
            typeof event.output === 'string' ? event.output : JSON.stringify(event.output),
        };
      }
      return msg;
    })
  );
}

/**
 * Handle session status updates
 */
function handleSessionStatus(
  event: WsEvent & { type: 'session.status' },
  deps: MessageHandlerDeps
): void {
  const { setIsLoading, setCanAbortSession, setClaudeStatus } = deps;

  // Update loading state based on processing status
  setIsLoading(event.isProcessing);
  setCanAbortSession(event.isProcessing);

  // Update provider-specific status
  setClaudeStatus(event.isProcessing ? 'processing' : null);
}

/**
 * Handle token budget updates
 */
function handleTokenBudget(
  event: WsEvent & { type: 'token.budget' },
  deps: MessageHandlerDeps
): void {
  const { setTokenBudget } = deps;

  const budget: TokenBudget = {
    used: event.used,
    limit: event.limit,
    remaining: event.remaining,
  };

  setTokenBudget(budget);
}

/**
 * Handle project updates
 */
function handleProjectsUpdated(
  event: WsEvent & { type: 'projects.updated' },
  deps: MessageHandlerDeps
): void {
  const {
    onProjectsUpdated,
    updateProjectsFromWebSocket,
    setExternalMessageUpdate,
    selectedSession,
    selectedProject,
    activeSessions,
  } = deps;

  // Handle external session file change detection
  if (event.changedFile && selectedSession && selectedProject) {
    // Extract session ID from changedFile (format: "project-name/session-id.jsonl")
    const normalized = event.changedFile.replace(/\\/g, '/');
    const changedFileParts = normalized.split('/');

    if (changedFileParts.length >= 2) {
      const filename = changedFileParts[changedFileParts.length - 1];
      const changedSessionId = filename.replace('.jsonl', '');

      // Check if this is the currently-selected session
      const sessionId = (selectedSession as any)?.id;
      if (changedSessionId === sessionId) {
        const isSessionActive = activeSessions?.has(sessionId) ?? false;

        if (!isSessionActive && setExternalMessageUpdate) {
          // Session is not active - safe to reload messages
          setExternalMessageUpdate((prev) => prev + 1);
        }
      }
    }
  }

  // Update projects through the projects hook
  if (updateProjectsFromWebSocket && event.projects) {
    updateProjectsFromWebSocket(
      event.projects,
      selectedProject,
      selectedSession,
      activeSessions || new Set()
    );
  }

  // Legacy callback for compatibility
  if (onProjectsUpdated) {
    onProjectsUpdated({
      projects: event.projects,
      changedFile: event.changedFile,
    });
  }
}

/**
 * Handle error events
 */
function handleError(event: WsEvent & { type: 'error' }, deps: MessageHandlerDeps): void {
  const { setChatMessages, setIsLoading, setCanAbortSession } = deps;

  // Add error message to chat
  setChatMessages((prev) => [
    ...prev,
    {
      type: 'error',
      content: event.error,
      timestamp: new Date(),
    },
  ]);

  // Reset loading state on error
  setIsLoading(false);
  setCanAbortSession(false);
}

/**
 * Handle system progress events
 */
function handleSystemProgress(
  event: WsEvent & { type: 'system.progress' },
  deps: MessageHandlerDeps
): void {
  const { setLoadingProgress } = deps;

  // If no setLoadingProgress callback, just log and return
  if (!setLoadingProgress) {
    console.log('[CONTRACT] System progress (no handler):', {
      progress: event.progress,
      step: event.step,
      loadId: event.loadId,
      current: event.current,
      total: event.total,
      phase: event.phase,
      message: event.message,
    });
    return;
  }

  // Create LoadingProgress object matching the legacy format
  const loadingProgress = {
    type: 'loading_progress', // Keep legacy type for compatibility
    loadId: event.loadId || '',
    current: event.current || 0,
    total: event.total || 100,
    phase: event.phase || 'loading',
    message: event.message,
  };

  // Handle completion phase
  if (event.phase === 'complete') {
    setLoadingProgress(loadingProgress);
    // Clear after a short delay
    setTimeout(() => setLoadingProgress(null), 500);
  } else {
    // Update progress
    setLoadingProgress(loadingProgress);
  }
}
