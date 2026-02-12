/**
 * Cursor message handlers
 * Handles all cursor-* message types from WebSocket
 */

import type { CursorMessage, MessageHandlerDeps, ChatMessage } from '../../types/messageHandlers';

export function handleCursorMessages(latestMessage: CursorMessage, deps: MessageHandlerDeps): void {
  const {
    setChatMessages: _setChatMessages,
    setIsLoading: _setIsLoading,
    setCanAbortSession: _setCanAbortSession,
    setClaudeStatus: _setClaudeStatus,
    setCurrentSessionId: _setCurrentSessionId,
    setIsSystemSessionChange: _setIsSystemSessionChange,
    currentSessionId: _currentSessionId,
    isSystemSessionChangeRef: _isSystemSessionChangeRef,
    onNavigateToSession: _onNavigateToSession,
    onSessionInactive: _onSessionInactive,
    onSessionNotProcessing: _onSessionNotProcessing,
    streamBufferRef: _streamBufferRef,
    streamTimerRef: _streamTimerRef,
    activeViewSessionId,
  } = deps;

  const isSystemInitForView =
    (latestMessage.isSystemInit ?? false) && latestMessage.viewSessionId === activeViewSessionId;

  switch (latestMessage.type) {
    case 'cursor-system':
      handleCursorSystem(latestMessage, isSystemInitForView, deps);
      break;

    case 'cursor-user':
      // Handle Cursor user messages (usually echoes)
      // Don't add user messages as they're already shown from input
      break;

    case 'cursor-tool-use':
      handleCursorToolUse(latestMessage, deps);
      break;

    case 'cursor-error':
      handleCursorError(latestMessage, deps);
      break;

    case 'cursor-result':
      handleCursorResult(latestMessage, deps);
      break;

    case 'cursor-output':
      handleCursorOutput(latestMessage, deps);
      break;
  }
}

function handleCursorSystem(
  latestMessage: CursorMessage,
  isSystemInitForView: boolean,
  deps: MessageHandlerDeps
): void {
  const {
    setIsSystemSessionChange,
    currentSessionId,
    isSystemSessionChangeRef,
    onNavigateToSession,
  } = deps;

  try {
    const cdata = latestMessage.data;
    if (cdata && cdata.type === 'system' && cdata.subtype === 'init' && cdata.session_id) {
      if (!isSystemInitForView) {
        return;
      }

      // If we already have a session and this differs, switch (duplication/redirect)
      if (currentSessionId && cdata.session_id !== currentSessionId) {
        console.log('🔄 Cursor session switch detected:', {
          originalSession: currentSessionId,
          newSession: cdata.session_id,
        });
        isSystemSessionChangeRef.current = true;
        setIsSystemSessionChange(true);
        if (onNavigateToSession) {
          onNavigateToSession(cdata.session_id);
        }
        return;
      }

      // If we don't yet have a session, adopt this one
      if (!currentSessionId) {
        console.log('🔄 Cursor new session init detected:', {
          newSession: cdata.session_id,
        });
        isSystemSessionChangeRef.current = true;
        setIsSystemSessionChange(true);
        if (onNavigateToSession) {
          onNavigateToSession(cdata.session_id);
        }
        return;
      }
    }
    // For other cursor-system messages, avoid dumping raw objects to chat
  } catch (_e) {
    console.warn('Error handling cursor-system message:', _e);
  }
}

function handleCursorToolUse(latestMessage: CursorMessage, deps: MessageHandlerDeps): void {
  const { setChatMessages } = deps;

  setChatMessages((prev: ChatMessage[]) => [
    ...prev,
    {
      type: 'assistant',
      content: `Using tool: ${latestMessage.tool} ${latestMessage.input ? `with ${latestMessage.input}` : ''}`,
      timestamp: new Date(),
      isToolUse: true,
      toolName: latestMessage.tool || '',
      toolInput: latestMessage.input || '',
    },
  ]);
}

function handleCursorError(latestMessage: CursorMessage, deps: MessageHandlerDeps): void {
  const { setIsLoading, setCanAbortSession, setClaudeStatus, setChatMessages } = deps;

  setIsLoading(false);
  setCanAbortSession(false);
  setClaudeStatus(null);

  // Show Cursor errors as error messages in chat
  setChatMessages((prev: ChatMessage[]) => [
    ...prev,
    {
      type: 'error',
      content: `Cursor error: ${latestMessage.error || 'Unknown error'}`,
      timestamp: new Date(),
    },
  ]);
}

function handleCursorResult(latestMessage: CursorMessage, deps: MessageHandlerDeps): void {
  const {
    setIsLoading,
    setCanAbortSession,
    setClaudeStatus,
    setCurrentSessionId,
    setChatMessages,
    currentSessionId,
    onSessionInactive,
    onSessionNotProcessing,
    streamBufferRef,
    streamTimerRef,
  } = deps;

  // Get session ID from message or fall back to current session
  const cursorCompletedSessionId = latestMessage.sessionId || currentSessionId;

  // Only update UI state if this is the current session
  if (cursorCompletedSessionId === currentSessionId || !cursorCompletedSessionId) {
    setIsLoading(false);
    setCanAbortSession(false);
    setClaudeStatus(null);
  }

  // Always mark the completed session as inactive and not processing
  if (cursorCompletedSessionId) {
    if (onSessionInactive) {
      onSessionInactive(cursorCompletedSessionId);
    }
    if (onSessionNotProcessing) {
      onSessionNotProcessing(cursorCompletedSessionId);
    }
  }

  // Only process result for current session
  if (cursorCompletedSessionId === currentSessionId) {
    try {
      const r = latestMessage.data || {};
      const textResult = typeof r.result === 'string' ? r.result : '';

      // Flush buffered deltas before finalizing
      if (streamTimerRef.current) {
        clearTimeout(streamTimerRef.current);
        streamTimerRef.current = null;
      }
      const pendingChunk = streamBufferRef.current;
      streamBufferRef.current = '';

      setChatMessages((prev: ChatMessage[]) => {
        const updated = [...prev];
        // Try to consolidate into the last streaming assistant message
        const last = updated[updated.length - 1];
        if (last && last.type === 'assistant' && !last.isToolUse && last.isStreaming) {
          // Replace streaming content with the final content so deltas don't remain
          const finalContent =
            textResult && textResult.trim()
              ? textResult
              : (last.content || '') + (pendingChunk || '');
          last.content = finalContent;
          last.isStreaming = false;
        } else if (textResult && textResult.trim()) {
          updated.push({
            type: r.is_error ? 'error' : 'assistant',
            content: textResult,
            timestamp: new Date(),
            isStreaming: false,
          });
        }
        return updated;
      });
    } catch (_e) {
      console.warn('Error handling cursor-result message:', _e);
    }
  }

  // Store session ID for future use and trigger refresh (for new sessions)
  const pendingCursorSessionId = sessionStorage.getItem('pendingSessionId');
  if (
    cursorCompletedSessionId &&
    !currentSessionId &&
    cursorCompletedSessionId === pendingCursorSessionId
  ) {
    setCurrentSessionId(cursorCompletedSessionId);
    sessionStorage.removeItem('pendingSessionId');

    // Trigger a project refresh to update the sidebar with the new session
    if (window.refreshProjects) {
      setTimeout(() => window.refreshProjects?.(), 500);
    }
  }
}

function handleCursorOutput(latestMessage: CursorMessage, deps: MessageHandlerDeps): void {
  const { setChatMessages, streamBufferRef, streamTimerRef } = deps;

  try {
    const raw = String(latestMessage.data ?? '');
    // Strip ANSI escape sequences and control characters from Cursor output
    // ESC sequence starter is \x1b (escape character)
    // Control characters may appear in output and need filtering
    // Using RegExp constructor and eslint-disable to handle control chars properly
    const ESC = String.fromCharCode(0x1b);
    const cleaned = raw
      .replace(new RegExp(`${ESC}\\[[0-9;?]*[A-Za-z]`, 'g'), '') // Strip ANSI escape codes
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '') // Strip control characters
      .trim();

    if (cleaned) {
      streamBufferRef.current += streamBufferRef.current ? `\n${cleaned}` : cleaned;

      if (!streamTimerRef.current) {
        streamTimerRef.current = setTimeout(() => {
          const chunk = streamBufferRef.current;
          streamBufferRef.current = '';
          streamTimerRef.current = null;

          if (!chunk) return;

          setChatMessages((prev: ChatMessage[]) => {
            const updated = [...prev];
            const last = updated[updated.length - 1];

            if (last && last.type === 'assistant' && !last.isToolUse && last.isStreaming) {
              last.content = last.content ? `${last.content}\n${chunk}` : chunk;
            } else {
              updated.push({
                type: 'assistant',
                content: chunk,
                timestamp: new Date(),
                isStreaming: true,
              });
            }
            return updated;
          });
        }, 100);
      }
    }
  } catch (_e) {
    console.warn('Error handling cursor-output message:', _e);
  }
}
