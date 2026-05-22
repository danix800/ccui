/**
 * Contract WebSocket Event Handler
 * Handles typed WsEvent messages using the new contract schema
 */

import { createLogger } from '@/utils/logger';
import { stripVideoMarkers } from '@shared/utils/video-markers';

import type { MessageHandlerDeps, TokenBudget } from '@/types/messageHandlers';
import type { AppChatMessage } from '@/types/ui-message';
import type { WsEvent } from '@shared/models';

const log = createLogger('contractEventHandler');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Format a tool_result output value for display.
 * Strings are returned as-is; objects/arrays are pretty-printed with
 * 2-space indentation so structured data (agentId, usage, etc.) remains
 * readable in the UI.
 */
function formatOutputForDisplay(output: unknown): string {
  if (typeof output === 'string') return output;
  try {
    return JSON.stringify(output, null, 2);
  } catch {
    return String(output);
  }
}

// ---------------------------------------------------------------------------

// Track session IDs that have been aborted/stopped to prevent stale messages
// from being rendered after the session status has been set to not-processing.
const abortedSessionIds = new Set<string>();

/**
 * Check if an incoming event belongs to an aborted session.
 * Events without a sessionId are let through (they may be global events).
 */
function isEventFromAbortedSession(event: WsEvent): boolean {
  return typeof event.sessionId === 'string' && abortedSessionIds.has(event.sessionId);
}

/**
 * Find the index of the parent Task tool-call message whose toolId matches
 * the given parentToolUseId.
 */
function findParentTaskIndex(messages: AppChatMessage[], parentToolUseId: string): number {
  return messages.findIndex((msg) => msg.isToolUse && msg.toolId === parentToolUseId);
}

/**
 * Handle typed WsEvent messages and update UI state accordingly
 * Routes based on event.type using discriminated union
 */
export function handleWsEvent(event: WsEvent, deps: MessageHandlerDeps): void {
  // Log for debugging during development
  log.debug('Handling WsEvent', { type: event.type, event });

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

    case 'session.created':
      handleSessionCreated(event, deps);
      break;

    case 'session.compacting':
      handleSessionCompacting(event, deps);
      break;

    case 'permission.request':
      handlePermissionRequest(event, deps);
      break;

    case 'permission.cancelled':
      handlePermissionCancelled(event, deps);
      break;

    case 'token.budget':
      handleTokenBudget(event, deps);
      break;

    case 'projects.updated':
      handleProjectsUpdated(event, deps);
      break;

    case 'taskmaster-project-updated':
    case 'taskmaster-tasks-updated':
    case 'taskmaster-mcp-status-changed':
    case 'taskmaster-update':
      // Global-only; handled by dedicated TaskMaster hook.
      break;

    case 'sessions.active':
      // Currently not consumed by the UI; keep for completeness.
      break;

    case 'permission.auto_allowed':
      // Informational-only; UI does not currently render these.
      break;

    case 'permission.auto_denied':
      handlePermissionAutoDenied(event, deps);
      break;

    case 'error':
      handleError(event, deps);
      break;

    case 'system.progress':
      handleSystemProgress(event, deps);
      break;

    case 'suggestion.result':
      // Handled by usePromptSuggestion hook directly from messages array
      break;

    case 'response.metrics':
      handleResponseMetrics(event, deps);
      break;

    default: {
      // TypeScript exhaustiveness check - this should never happen
      const _exhaustive: never = event;
      log.warn('Unknown WsEvent', { event: _exhaustive });
      break;
    }
  }
}

/**
 * Handle streaming message deltas (text or thinking)
 */
function handleChatDelta(event: WsEvent & { type: 'chat.delta' }, deps: MessageHandlerDeps): void {
  const { setChatMessages, setStreamingMessage, setStreamingThinking } = deps;

  // Ignore messages from aborted sessions
  if (isEventFromAbortedSession(event)) return;

  if (event.kind === 'thinking') {
    // Update thinking state for current streaming message
    setStreamingThinking(event.delta);

    // If this thinking delta belongs to a subagent, route it into the parent Task card.
    if (event.parentToolUseId) {
      setChatMessages((prev) => {
        const parentIdx = findParentTaskIndex(prev, event.parentToolUseId!);
        if (parentIdx === -1) return prev;

        const updated = [...prev];
        const parentMsg = { ...updated[parentIdx] };
        const children = [...(parentMsg.childMessages || [])];
        const lastChild = children[children.length - 1];

        if (
          lastChild &&
          lastChild.type === 'assistant' &&
          lastChild.isThinking &&
          lastChild.isStreaming &&
          !lastChild.isToolUse
        ) {
          children[children.length - 1] = {
            ...lastChild,
            content: (lastChild.content || '') + event.delta,
          };
        } else if (event.delta) {
          children.push({
            type: 'assistant',
            content: event.delta,
            timestamp: new Date(),
            isThinking: true,
            isStreaming: true,
          });
        }

        parentMsg.childMessages = children;
        updated[parentIdx] = parentMsg;
        return updated;
      });
      return;
    }

    // Append thinking in main stream as a dedicated thinking message.
    setChatMessages((prev) => {
      const updated = [...prev];
      const lastMessage = updated[updated.length - 1];

      if (
        lastMessage &&
        lastMessage.type === 'assistant' &&
        lastMessage.isThinking &&
        lastMessage.isStreaming &&
        !lastMessage.isToolUse
      ) {
        lastMessage.content += event.delta;
        return updated;
      }

      if (!event.delta) return prev;

      updated.push({
        type: 'assistant',
        content: event.delta,
        timestamp: new Date(),
        isThinking: true,
        isStreaming: true,
      });
      return updated;
    });
  } else {
    // If this delta belongs to a subagent, route it into the parent Task's childMessages
    if (event.parentToolUseId) {
      setChatMessages((prev) => {
        const parentIdx = findParentTaskIndex(prev, event.parentToolUseId!);
        if (parentIdx === -1) return prev; // Parent not found, skip

        const updated = [...prev];
        const parentMsg = { ...updated[parentIdx] };
        const children = [...(parentMsg.childMessages || [])];

        // Append to last streaming child message, or create a new one
        const lastChild = children[children.length - 1];
        if (
          lastChild &&
          lastChild.type === 'assistant' &&
          lastChild.isStreaming &&
          !lastChild.isToolUse
        ) {
          children[children.length - 1] = {
            ...lastChild,
            content: (lastChild.content || '') + event.delta,
          };
        } else {
          children.push({
            type: 'assistant',
            content: event.delta,
            timestamp: new Date(),
            isStreaming: true,
          });
        }

        parentMsg.childMessages = children;
        updated[parentIdx] = parentMsg;
        return updated;
      });
      return; // Do NOT add to main stream
    }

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

      // Don't create a new streaming message for empty deltas — they come from
      // content_block_start events and would produce phantom empty assistant blocks
      if (!event.delta) {
        return prev;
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
  const { setChatMessages, setStreamingMessage, setIsLoading, setCanAbortSession } = deps;

  // Ignore messages from aborted sessions
  if (isEventFromAbortedSession(event)) return;

  const toEpochMs = (value: unknown): number | null => {
    if (value instanceof Date) {
      const ms = value.getTime();
      return Number.isFinite(ms) ? ms : null;
    }

    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : null;
    }

    if (typeof value === 'string') {
      const ms = Date.parse(value);
      return Number.isFinite(ms) ? ms : null;
    }

    return null;
  };

  const isDuplicateRecentMessage = (
    messages: Array<{
      type: string;
      content: string;
      timestamp: Date | string | number;
      isStreaming?: boolean;
      isToolUse?: boolean;
    }>,
    role: 'user' | 'assistant',
    content: string,
    eventTime: number
  ): boolean => {
    const targetType = role === 'assistant' ? 'assistant' : 'user';
    const recent = messages.slice(-20);
    return recent.some((msg) => {
      if (msg.type !== targetType) return false;
      if (msg.isStreaming || msg.isToolUse) return false;
      if (msg.content !== content) return false;
      const msgTime = toEpochMs(msg.timestamp);
      if (msgTime === null) return false;
      return Math.abs(msgTime - eventTime) < 5000;
    });
  };

  // If this message belongs to a subagent, nest it inside the parent Task's childMessages
  if (event.parentToolUseId) {
    setChatMessages((prev) => {
      const parentIdx = findParentTaskIndex(prev, event.parentToolUseId!);
      if (parentIdx === -1) return prev;

      const updated = [...prev];
      const parentMsg = { ...updated[parentIdx] };
      const children = [...(parentMsg.childMessages || [])];

      // Finalize any streaming child
      const lastChild = children[children.length - 1];
      if (
        lastChild &&
        lastChild.type === event.role &&
        lastChild.isStreaming &&
        !lastChild.isToolUse
      ) {
        children[children.length - 1] = {
          ...lastChild,
          content: event.content,
          isStreaming: false,
        };
      } else {
        // De-dupe: both SDK streaming and sidechain poller may deliver the
        // same assistant text for a subagent.  Skip if an identical
        // non-streaming child already exists.
        const childType =
          event.role === 'assistant' ? 'assistant' : event.role === 'user' ? 'user' : 'system';
        const isDup = children.some(
          (c) =>
            c.type === childType && !c.isStreaming && !c.isToolUse && c.content === event.content
        );
        if (!isDup) {
          children.push({
            type: childType,
            content: event.content,
            timestamp: new Date(),
            isStreaming: false,
          });
        }
      }

      parentMsg.childMessages = children;
      updated[parentIdx] = parentMsg;
      return updated;
    });
    return;
  }

  // Add complete message to chat
  setChatMessages((prev) => {
    const updated = [...prev];

    // De-dupe user echoes using clientMessageId when available.
    if (event.role === 'user' && typeof event.clientMessageId === 'string') {
      const clientMessageId = event.clientMessageId;
      if (updated.some((msg) => msg.type === 'user' && msg.clientMessageId === clientMessageId)) {
        return updated;
      }
    }

    // De-dupe broadcast user messages (multi-panel sync can echo to sender)
    if (event.role === 'user') {
      const eventTime = toEpochMs(event.timestamp) ?? Date.now();
      if (isDuplicateRecentMessage(updated, 'user', event.content, eventTime)) {
        return updated;
      }
    }

    // De-dupe broadcast assistant messages (multiple WS clients can echo back)
    if (event.role === 'assistant') {
      const eventTime = toEpochMs(event.timestamp) ?? Date.now();
      if (isDuplicateRecentMessage(updated, 'assistant', event.content, eventTime)) {
        return updated;
      }
    }

    // If last message is streaming and same role, mark it complete instead of adding new
    const lastMessage = updated[updated.length - 1];
    if (
      lastMessage &&
      lastMessage.type === event.role &&
      lastMessage.isStreaming &&
      !lastMessage.isThinking &&
      !lastMessage.isToolUse
    ) {
      lastMessage.content = event.content;
      lastMessage.isStreaming = false;
      // Preserve messageUuid for assistant messages (used by rewind)
      if (event.role === 'assistant' && 'messageUuid' in event && event.messageUuid) {
        lastMessage.messageUuid = event.messageUuid as string;
      }
      return updated;
    }

    // Add new complete message
    // Strip video metadata markers from user messages (they are JSONL-only markers)
    let displayContent = event.content;
    if (event.role === 'user' && typeof displayContent === 'string') {
      displayContent = stripVideoMarkers(displayContent);
    }
    updated.push({
      type: event.role === 'assistant' ? 'assistant' : event.role === 'user' ? 'user' : 'system',
      content: displayContent,
      timestamp: new Date(),
      isStreaming: false,
      clientMessageId:
        event.role === 'user' && typeof event.clientMessageId === 'string'
          ? event.clientMessageId
          : undefined,
      // Preserve messageUuid for assistant messages (used by rewind)
      messageUuid:
        event.role === 'assistant' && 'messageUuid' in event
          ? (event.messageUuid as string)
          : undefined,
    });

    return updated;
  });

  // For observer panels, a user message implies the session is about to process.
  if (event.role === 'user') {
    setIsLoading(true);
    setCanAbortSession(true);
  }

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

  // Ignore messages from aborted sessions
  if (isEventFromAbortedSession(event)) return;

  // If this tool call belongs to a subagent, nest it inside the parent Task's childMessages
  if (event.parentToolUseId) {
    setChatMessages((prev) => {
      const parentIdx = findParentTaskIndex(prev, event.parentToolUseId!);
      if (parentIdx === -1) return prev;

      const updated = [...prev];
      const parentMsg = { ...updated[parentIdx] };
      const children = [...(parentMsg.childMessages || [])];

      // Check if tool call already exists in children
      const exists = children.some((msg) => msg.isToolUse && msg.toolId === event.toolCallId);
      if (exists) return prev;

      children.push({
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

      parentMsg.childMessages = children;
      updated[parentIdx] = parentMsg;
      return updated;
    });
    return;
  }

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

  // Ignore messages from aborted sessions
  if (isEventFromAbortedSession(event)) return;

  // If this result belongs to a subagent tool, update it inside the parent Task's childMessages
  if (event.parentToolUseId) {
    setChatMessages((prev) => {
      const parentIdx = findParentTaskIndex(prev, event.parentToolUseId!);
      if (parentIdx === -1) return prev;

      const updated = [...prev];
      const parentMsg = { ...updated[parentIdx] };
      parentMsg.childMessages = (parentMsg.childMessages || []).map((child) => {
        if (child.isToolUse && child.toolId === event.toolCallId) {
          return {
            ...child,
            toolResult: {
              content: formatOutputForDisplay(event.output),
              isError: event.isError || false,
            },
          };
        }
        return child;
      });
      updated[parentIdx] = parentMsg;
      return updated;
    });
    return;
  }

  setChatMessages((prev) =>
    prev.map((msg) => {
      if (msg.isToolUse && msg.toolId === event.toolCallId) {
        return {
          ...msg,
          toolResult: {
            content: formatOutputForDisplay(event.output),
            isError: event.isError || false,
          },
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
  const {
    setIsLoading,
    setCanAbortSession,
    setClaudeStatus,
    setStreamingMessage,
    setStreamingThinking,
    activeViewSessionId,
    onSessionInactive,
    onSessionNotProcessing,
  } = deps;

  // Update loading/abort state ONLY for the session the user is currently viewing
  // (or when sessionId is absent / no active view — same guard as streaming/compacting)
  if (!event.sessionId || !activeViewSessionId || activeViewSessionId === event.sessionId) {
    setIsLoading(event.isProcessing);
    setCanAbortSession(event.isProcessing);
    setClaudeStatus(event.isProcessing ? 'processing' : null);
  }

  // When a session starts processing again, clear its aborted flag
  if (event.isProcessing && event.sessionId) {
    abortedSessionIds.delete(event.sessionId);
  }

  if (!event.isProcessing) {
    // Mark session as aborted so subsequent stale messages are ignored
    if (event.sessionId) {
      abortedSessionIds.add(event.sessionId);
      onSessionNotProcessing?.(event.sessionId);
      onSessionInactive?.(event.sessionId);

      // Forward preliminary response metrics (TTFT + latency, no TPS yet)
      if (event.responseMetrics && deps.onResponseMetrics) {
        deps.onResponseMetrics(event.sessionId, {
          ttftMs: event.responseMetrics.ttftMs,
          tps: event.responseMetrics.tps ?? 0,
          totalLatencyMs: event.responseMetrics.totalLatencyMs,
        });
      }
      // NOTE: Do NOT clear pending permission requests here.
      // Permission requests have their own lifecycle events
      // (permission.cancelled) and a countdown timer in the UI.
      // Clearing them on session-idle
      // causes a race where the banner is wiped before the user can act.
    }

    // Clear any lingering streaming UI for the active view (or when sessionId is missing).
    if (!event.sessionId || !activeViewSessionId || activeViewSessionId === event.sessionId) {
      setStreamingMessage('');
      setStreamingThinking('');
      // Clear compacting state when session stops processing
      deps.setIsCompacting(false);
      // Don't reset showPermissionBanner — PermissionBanner visibility is
      // driven by currentSessionRequests.length, so it self-hides when empty.
    }
  }
}

function handleSessionCreated(
  event: WsEvent & { type: 'session.created' },
  deps: MessageHandlerDeps
): void {
  const {
    setCurrentSessionId,
    setIsSystemSessionChange,
    setPendingPermissionRequests,
    currentSessionId,
    pendingViewSessionRef,
    isSystemSessionChangeRef,
    onReplaceTemporarySession,
  } = deps;

  // Persist provider->app mapping so follow-up messages can resume correctly without
  // waiting for a full projects refresh / sidebar re-hydration.
  if (event.sessionId && event.providerSessionId) {
    try {
      sessionStorage.setItem(`providerSessionId:${event.sessionId}`, event.providerSessionId);
    } catch (error) {
      log.warn('Failed to persist providerSessionId mapping', { err: error });
    }
  }

  const pendingAppSessionId = (() => {
    try {
      return sessionStorage.getItem('pendingAppSessionId');
    } catch {
      return null;
    }
  })();

  const tempSessionId =
    typeof currentSessionId === 'string' &&
    (currentSessionId.startsWith('new-session-') ||
      (currentSessionId.startsWith('app-') && pendingAppSessionId === currentSessionId))
      ? currentSessionId
      : null;

  // New app-session flow: the UI navigates optimistically using a client-generated `app-*` id.
  // When we get the server ack (with providerSessionId), refresh projects to replace any
  // optimistic sidebar entry and clear the pending marker.
  if (event.sessionId && pendingAppSessionId && event.sessionId === pendingAppSessionId) {
    try {
      sessionStorage.removeItem('pendingAppSessionId');
    } catch (error) {
      log.warn('Failed to clear pendingAppSessionId', { err: error });
    }
  }

  // New session created by backend - we receive the real session ID here.
  // Also handle the case where the UI is using a temporary "new-session-*" ID.
  if (event.sessionId && (!currentSessionId || tempSessionId)) {
    sessionStorage.setItem('pendingSessionId', event.sessionId);

    try {
      if (pendingViewSessionRef.current && typeof pendingViewSessionRef.current === 'object') {
        // Always update the sessionId: the ref may already hold the optimistic `app-xxx`
        // ID set by useMessageSubmit. Replace it with the real session ID so that
        // useSessionLoader's early-return guard still matches after the URL navigates
        // from /session/app-xxx to /session/<realId>.
        pendingViewSessionRef.current.sessionId = event.sessionId;
      }
    } catch (error) {
      log.warn('Failed to attach sessionId to pendingViewSessionRef', { err: error });
    }

    // Mark as system change to prevent clearing messages when session ID updates
    isSystemSessionChangeRef.current = true;
    setIsSystemSessionChange(true);

    // Immediately update currentSessionId so permission requests can match
    setCurrentSessionId(event.sessionId);

    // Session Protection: Replace temporary "new-session-*" identifier with real session ID
    if (onReplaceTemporarySession) {
      // Prefer an explicit temp id if we have one; otherwise treat this as a no-op replacement.
      if (tempSessionId) {
        onReplaceTemporarySession(tempSessionId, event.sessionId);
      }
    }

    // Attach the real session ID to any pending permission requests so they
    // do not disappear during the "new-session -> real-session" transition.
    setPendingPermissionRequests((prev) =>
      prev.map((req) => (req.sessionId ? req : { ...req, sessionId: event.sessionId }))
    );

    // URL Redirect: Update the URL to include the new session ID
    if (deps.onNavigateToSession) {
      deps.onNavigateToSession(event.sessionId);
    }
  }
}

/**
 * Handle session compacting status updates
 */
function handleSessionCompacting(
  event: WsEvent & { type: 'session.compacting' },
  deps: MessageHandlerDeps
): void {
  const { setIsCompacting, activeViewSessionId } = deps;

  // Only update compacting state for the currently viewed session (or when sessionId is absent)
  if (!event.sessionId || !activeViewSessionId || activeViewSessionId === event.sessionId) {
    log.debug('Compacting state change', { isCompacting: event.isCompacting });
    setIsCompacting(event.isCompacting);
  }
}

function handlePermissionRequest(
  event: WsEvent & { type: 'permission.request' },
  deps: MessageHandlerDeps
): void {
  const { setPendingPermissionRequests } = deps;

  setPendingPermissionRequests((prev) => {
    const existing = prev.some((req) => req.requestId === event.requestId);
    if (existing) {
      return prev.map((req) =>
        req.requestId === event.requestId
          ? {
              ...req,
              sessionId: event.sessionId ?? req.sessionId,
              toolName: event.toolName,
              input: event.input,
              updatedAt: new Date().toISOString(),
            }
          : req
      );
    }

    return [
      ...prev,
      {
        requestId: event.requestId,
        sessionId: event.sessionId,
        toolName: event.toolName,
        input: event.input,
        createdAt: new Date().toISOString(),
      },
    ];
  });
}

function handlePermissionCancelled(
  event: WsEvent & { type: 'permission.cancelled' },
  deps: MessageHandlerDeps
): void {
  const { setPendingPermissionRequests } = deps;
  setPendingPermissionRequests((prev) => prev.filter((req) => req.requestId !== event.requestId));
}

/**
 * Handle permission auto-denied events (e.g. from opencode restricted execution mode).
 * Injects a visible system message so users understand why a tool was rejected.
 */
function handlePermissionAutoDenied(
  event: WsEvent & { type: 'permission.auto_denied' },
  deps: MessageHandlerDeps
): void {
  const { setChatMessages, activeViewSessionId } = deps;

  // Only show for the currently viewed session
  if (event.sessionId && activeViewSessionId && event.sessionId !== activeViewSessionId) {
    return;
  }

  const toolName = event.toolName || 'UnknownTool';
  const reason = event.reason || 'Permission auto-denied by provider';
  const content = `Permission auto-denied for tool **${toolName}**: ${reason}`;

  setChatMessages((prev) => [
    ...prev,
    {
      type: 'system',
      content,
      timestamp: new Date(),
    },
  ]);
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
    total: event.limit,
    remaining: event.remaining,
    inputTokens: event.inputTokens,
    outputTokens: event.outputTokens,
    cacheReadTokens: event.cacheReadTokens,
    cacheCreationTokens: event.cacheCreationTokens,
    model: event.model,
    costUsd: event.costUsd,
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
  log.debug('projects.updated received', {
    changedFile: event.changedFile ?? '(none)',
    time: new Date().toISOString(),
    selectedSession: deps.selectedSession?.id,
    selectedProject: deps.selectedProject?.id,
  });
  const {
    onProjectsUpdated,
    updateProjectsFromWebSocket,
    setExternalMessageUpdate,
    isLoading,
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

      // Check if this is the currently-selected session.
      // changedSessionId comes from Claude JSONL filename (provider session id),
      // while the UI session id can be app_session_id.
      const currentAppSessionId = selectedSession?.id;
      const candidateIds = [
        selectedSession?.id,
        selectedSession?.session_id,
        selectedSession?.provider_session_id,
      ].filter((id): id is string => typeof id === 'string' && id.length > 0);

      if (candidateIds.includes(changedSessionId)) {
        const isSessionActive =
          (typeof currentAppSessionId === 'string' && activeSessions?.has(currentAppSessionId)) ??
          false;

        if ((!isSessionActive || !isLoading) && setExternalMessageUpdate) {
          // Session is not active - safe to reload messages
          log.debug('projects.updated triggering setExternalMessageUpdate', {
            changedSessionId,
            isSessionActive,
            isLoading,
            time: new Date().toISOString(),
          });
          setExternalMessageUpdate((prev) => prev + 1);
        }
      }
    }
  }

  // Update projects through the projects hook
  if (updateProjectsFromWebSocket && event.projects) {
    updateProjectsFromWebSocket(
      event.projects as unknown as Parameters<typeof updateProjectsFromWebSocket>[0],
      selectedProject,
      selectedSession ?? null,
      activeSessions || new Set()
    );
  }

  // Legacy callback for compatibility
  if (onProjectsUpdated) {
    onProjectsUpdated({
      projects: event.projects as unknown as Parameters<
        NonNullable<typeof onProjectsUpdated>
      >[0]['projects'],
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
    log.debug('System progress (no handler)', {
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
    type: 'loading_progress' as const, // Keep legacy type for compatibility
    loadId: event.loadId || '',
    progress: event.progress,
    step: event.step,
    current: event.current || 0,
    total: event.total || 100,
    phase: event.phase || 'loading',
    currentProject: event.step || undefined,
    message: event.message,
  };

  setLoadingProgress(loadingProgress);
}

/**
 * Handle response metrics event (full TTFT/TPS/latency from completed query).
 * Attaches metrics to the last top-level assistant message so each turn has its own data.
 */
function handleResponseMetrics(
  event: WsEvent & { type: 'response.metrics' },
  deps: MessageHandlerDeps
): void {
  if (!event.sessionId) return;

  const metrics = {
    ttftMs: event.ttftMs,
    tps: event.tps,
    totalLatencyMs: event.totalLatencyMs,
  };

  // Also call the hook-based setter for backwards compat (PerformanceTab might use it)
  deps.onResponseMetrics?.(event.sessionId, metrics);

  // Attach to the last assistant message in the chat
  deps.setChatMessages((prev) => {
    // Find last top-level assistant message (no parentToolUseId, not thinking)
    for (let i = prev.length - 1; i >= 0; i--) {
      if (prev[i].type === 'assistant' && !prev[i].parentToolUseId && !prev[i].isThinking) {
        const updated = [...prev];
        updated[i] = { ...updated[i], responseMetrics: metrics };
        return updated;
      }
    }
    return prev;
  });
}
