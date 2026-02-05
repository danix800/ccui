/**
 * Claude message handlers
 * Handles all claude-* message types from WebSocket
 */

import { formatUsageLimitText } from '../../utils/messageFormatting';

export function handleClaudeMessages(latestMessage, deps) {
  const {
    setChatMessages,
    setIsLoading,
    setCanAbortSession,
    setPendingPermissionRequests,
    setCurrentSessionId,
    setIsSystemSessionChange,
    setStreamingMessage,
    setStreamingThinking,
    currentSessionId,
    activeViewSessionId,
    pendingViewSessionRef,
    isSystemSessionChangeRef,
    onReplaceTemporarySession,
    onNavigateToSession,
    provider,
    selectedSession,
    setShowPermissionBanner,
    decodeHtmlEntities,
    safeJsonParse,
    streamBufferRef,
    streamTimerRef,
    authenticatedFetch
  } = deps;

  const messageData = latestMessage.data;
  const isSystemInitForView = latestMessage.isSystemInit && latestMessage.viewSessionId === activeViewSessionId;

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

    case 'claude-error':
      handleClaudeError(latestMessage, deps);
      break;

    case 'claude-complete':
      handleClaudeComplete(latestMessage, deps);
      break;

    case 'claude-status':
      handleClaudeStatus(latestMessage, deps);
      break;
  }
}

function handleClaudeResponse(latestMessage, messageData, isSystemInitForView, deps) {
  const {
    setChatMessages,
    setCurrentSessionId,
    setIsSystemSessionChange,
    currentSessionId,
    isSystemSessionChangeRef,
    onNavigateToSession,
    decodeHtmlEntities,
    streamBufferRef,
    streamTimerRef
  } = deps;

  // Handle Cursor streaming format (content_block_delta / content_block_stop)
  if (messageData && typeof messageData === 'object' && messageData.type) {
    if (messageData.type === 'content_block_delta' && messageData.delta?.text) {
      // Decode HTML entities and buffer deltas
      const decodedText = decodeHtmlEntities(messageData.delta.text);
      streamBufferRef.current += decodedText;
      if (!streamTimerRef.current) {
        streamTimerRef.current = setTimeout(() => {
          const chunk = streamBufferRef.current;
          streamBufferRef.current = '';
          streamTimerRef.current = null;
          if (!chunk) return;
          setChatMessages(prev => {
            const updated = [...prev];
            const last = updated[updated.length - 1];
            if (last && last.type === 'assistant' && !last.isToolUse && last.isStreaming) {
              last.content = (last.content || '') + chunk;
            } else {
              updated.push({ type: 'assistant', content: chunk, timestamp: new Date(), isStreaming: true });
            }
            return updated;
          });
        }, 100);
      }
      return;
    }
    if (messageData.type === 'content_block_stop') {
      // Flush any buffered text and mark streaming message complete
      if (streamTimerRef.current) {
        clearTimeout(streamTimerRef.current);
        streamTimerRef.current = null;
      }
      const chunk = streamBufferRef.current;
      streamBufferRef.current = '';
      if (chunk) {
        setChatMessages(prev => {
          const updated = [...prev];
          const last = updated[updated.length - 1];
          if (last && last.type === 'assistant' && !last.isToolUse && last.isStreaming) {
            last.content = (last.content || '') + chunk;
          } else {
            updated.push({ type: 'assistant', content: chunk, timestamp: new Date(), isStreaming: true });
          }
          return updated;
        });
      }
      setChatMessages(prev => {
        const updated = [...prev];
        const last = updated[updated.length - 1];
        if (last && last.type === 'assistant' && last.isStreaming) {
          last.isStreaming = false;
        }
        return updated;
      });
      return;
    }
  }

  // Handle Claude CLI session duplication bug workaround
  if (latestMessage.data.type === 'system' &&
      latestMessage.data.subtype === 'init' &&
      latestMessage.data.session_id &&
      currentSessionId &&
      latestMessage.data.session_id !== currentSessionId &&
      isSystemInitForView) {

    console.log('🔄 Claude CLI session duplication detected:', {
      originalSession: currentSessionId,
      newSession: latestMessage.data.session_id
    });

    isSystemSessionChangeRef.current = true;
    setIsSystemSessionChange(true);

    if (onNavigateToSession) {
      onNavigateToSession(latestMessage.data.session_id);
    }
    return;
  }

  // Handle system/init for new sessions
  if (latestMessage.data.type === 'system' &&
      latestMessage.data.subtype === 'init' &&
      latestMessage.data.session_id &&
      !currentSessionId &&
      isSystemInitForView) {

    console.log('🔄 New session init detected:', {
      newSession: latestMessage.data.session_id
    });

    isSystemSessionChangeRef.current = true;
    setIsSystemSessionChange(true);

    if (onNavigateToSession) {
      onNavigateToSession(latestMessage.data.session_id);
    }
    return;
  }

  // For system/init messages that match current session, just ignore them
  if (latestMessage.data.type === 'system' &&
      latestMessage.data.subtype === 'init' &&
      latestMessage.data.session_id &&
      currentSessionId &&
      latestMessage.data.session_id === currentSessionId &&
      isSystemInitForView) {
    console.log('🔄 System init message for current session, ignoring');
    return;
  }

  // Handle different types of content in the response
  if (Array.isArray(messageData.content)) {
    for (const part of messageData.content) {
      if (part.type === 'tool_use') {
        // Add tool use message
        const toolInput = part.input ? JSON.stringify(part.input, null, 2) : '';
        setChatMessages(prev => {
          const exists = prev.some(msg => msg.isToolUse && msg.toolId === part.id);
          if (exists) {
            return prev;
          }
          return [...prev, {
            type: 'assistant',
            content: '',
            timestamp: new Date(),
            isToolUse: true,
            toolName: part.name,
            toolInput: toolInput,
            toolId: part.id,
            toolResult: null
          }];
        });
      } else if (part.type === 'text' && part.text?.trim()) {
        let content = decodeHtmlEntities(part.text);
        content = formatUsageLimitText(content);

        setChatMessages(prev => {
          const now = Date.now();
          const exists = prev.some(msg =>
            msg.type === 'assistant' &&
            !msg.isToolUse &&
            msg.content === content &&
            msg.timestamp && (now - new Date(msg.timestamp).getTime()) < 2000
          );
          if (exists) {
            return prev;
          }
          return [...prev, {
            type: 'assistant',
            content: content,
            timestamp: new Date()
          }];
        });
      }
    }
  } else if (typeof messageData.content === 'string' && messageData.content.trim()) {
    let content = decodeHtmlEntities(messageData.content);
    content = formatUsageLimitText(content);

    setChatMessages(prev => {
      const now = Date.now();
      const exists = prev.some(msg =>
        msg.type === 'assistant' &&
        !msg.isToolUse &&
        msg.content === content &&
        msg.timestamp && (now - new Date(msg.timestamp).getTime()) < 2000
      );
      if (exists) {
        return prev;
      }
      return [...prev, {
        type: 'assistant',
        content: content,
        timestamp: new Date()
      }];
    });
  }

  // Handle tool results from user messages
  if (messageData.role === 'user' && Array.isArray(messageData.content)) {
    for (const part of messageData.content) {
      if (part.type === 'tool_result') {
        setChatMessages(prev => prev.map(msg => {
          if (msg.isToolUse && msg.toolId === part.tool_use_id) {
            return {
              ...msg,
              toolResult: {
                content: part.content,
                isError: part.is_error,
                timestamp: new Date()
              }
            };
          }
          return msg;
        }));
      }
    }
  }
}

function handleClaudeOutput(latestMessage, deps) {
  const { setChatMessages, streamBufferRef, streamTimerRef } = deps;

  const cleaned = String(latestMessage.data || '');
  if (cleaned.trim()) {
    streamBufferRef.current += (streamBufferRef.current ? `\n${cleaned}` : cleaned);
    if (!streamTimerRef.current) {
      streamTimerRef.current = setTimeout(() => {
        const chunk = streamBufferRef.current;
        streamBufferRef.current = '';
        streamTimerRef.current = null;
        if (!chunk) return;
        setChatMessages(prev => {
          const updated = [...prev];
          const last = updated[updated.length - 1];
          if (last && last.type === 'assistant' && !last.isToolUse && last.isStreaming) {
            last.content = last.content ? `${last.content}\n${chunk}` : chunk;
          } else {
            updated.push({ type: 'assistant', content: chunk, timestamp: new Date(), isStreaming: true });
          }
          return updated;
        });
      }, 100);
    }
  }
}

function handleClaudeInteractivePrompt(latestMessage, deps) {
  const { setChatMessages } = deps;

  setChatMessages(prev => [...prev, {
    type: 'assistant',
    content: latestMessage.data,
    timestamp: new Date(),
    isInteractivePrompt: true
  }]);
}

function handleClaudePermissionRequest(latestMessage, deps) {
  const {
    setPendingPermissionRequests,
    setIsLoading,
    setCanAbortSession,
    setChatMessages,
    setShowPermissionBanner,
    provider,
    selectedSession,
    currentSessionId
  } = deps;

  console.log('[DEBUG] Received permission request:', {
    provider,
    requestId: latestMessage.requestId,
    toolName: latestMessage.toolName,
    sessionId: latestMessage.sessionId,
    currentSessionId,
    selectedSessionId: selectedSession?.id
  });

  if (provider !== 'claude' || !latestMessage.requestId) {
    console.log('[DEBUG] Skipping permission request - invalid provider or missing requestId');
    return;
  }

  setPendingPermissionRequests(prev => {
    if (prev.some(req => req.requestId === latestMessage.requestId)) {
      console.log('[DEBUG] Permission request already exists:', latestMessage.requestId);
      return prev;
    }
    const newRequests = [
      ...prev,
      {
        requestId: latestMessage.requestId,
        toolName: latestMessage.toolName || 'UnknownTool',
        input: latestMessage.input,
        context: latestMessage.context,
        sessionId: latestMessage.sessionId || null,
        receivedAt: new Date()
      }
    ];
    console.log('[DEBUG] Updated pending permission requests:', newRequests);
    return newRequests;
  });

  const requestSessionId = latestMessage.sessionId;
  const currentViewSessionId = selectedSession?.id || currentSessionId;
  const isCurrentSession = requestSessionId === currentViewSessionId ||
    (!requestSessionId && !currentViewSessionId) ||
    (requestSessionId && latestMessage.viewSessionId === requestSessionId);

  if (isCurrentSession) {
    setIsLoading(true);
    setCanAbortSession(true);

    const tool = latestMessage.toolName || 'Unknown tool';
    setChatMessages(prev => [...prev, {
      type: 'tool-permission',
      content: `Requesting permission to use: ${tool}`,
      timestamp: new Date(),
      requestId: latestMessage.requestId,
      toolName: tool,
      input: latestMessage.input,
      context: latestMessage.context
    }]);
  }

  setShowPermissionBanner(true);
}

function handleClaudePermissionApproved(latestMessage, deps) {
  const { setChatMessages, setPendingPermissionRequests } = deps;

  console.log('[DEBUG] Permission approved:', latestMessage.requestId);

  setChatMessages(prev => prev.map(msg => {
    if (msg.type === 'tool-permission' && msg.requestId === latestMessage.requestId) {
      return { ...msg, status: 'approved' };
    }
    return msg;
  }));

  setPendingPermissionRequests(prev =>
    prev.filter(req => req.requestId !== latestMessage.requestId)
  );
}

function handleClaudePermissionDenied(latestMessage, deps) {
  const { setChatMessages, setPendingPermissionRequests, setIsLoading } = deps;

  console.log('[DEBUG] Permission denied:', latestMessage.requestId);

  setChatMessages(prev => prev.map(msg => {
    if (msg.type === 'tool-permission' && msg.requestId === latestMessage.requestId) {
      return { ...msg, status: 'denied' };
    }
    return msg;
  }));

  setPendingPermissionRequests(prev =>
    prev.filter(req => req.requestId !== latestMessage.requestId)
  );

  setIsLoading(false);
}

function handleClaudePermissionTimeoutFallback(latestMessage, deps) {
  const { setChatMessages, setIsLoading } = deps;

  console.log('[DEBUG] Permission timeout fallback - using auto-allowed decision');

  const { requestId, toolName, input, decision } = latestMessage;

  setChatMessages(prev => prev.map(msg => {
    if (msg.type === 'tool-permission' && msg.requestId === requestId) {
      return {
        ...msg,
        status: 'auto-' + decision,
        autoReason: `Timeout - auto-${decision} based on tool safety`
      };
    }
    return msg;
  }));

  if (decision === 'denied') {
    setIsLoading(false);
  }
}

function handleClaudeError(latestMessage, deps) {
  const { setIsLoading, setCanAbortSession, setChatMessages } = deps;

  setIsLoading(false);
  setCanAbortSession(false);

  if (latestMessage.data && latestMessage.data.trim()) {
    setChatMessages(prev => [...prev, {
      type: 'error',
      content: latestMessage.data,
      timestamp: new Date()
    }]);
  }
}

function handleClaudeComplete(latestMessage, deps) {
  const {
    setIsLoading,
    setCanAbortSession,
    setSelectedSession,
    currentSessionId,
    authenticatedFetch,
    selectedSession,
    streamBufferRef,
    streamTimerRef,
    setChatMessages
  } = deps;

  const completedSessionId = latestMessage.sessionId || currentSessionId || sessionStorage.getItem('pendingSessionId');

  if (completedSessionId) {
    sessionStorage.removeItem('pendingSessionId');
  }

  setIsLoading(false);
  setCanAbortSession(false);

  if (completedSessionId && selectedSession?.id === completedSessionId) {
    setSelectedSession(prev => ({
      ...prev,
      hasChanges: false
    }));

    if (authenticatedFetch) {
      authenticatedFetch(`/api/sessions/claude/${completedSessionId}`, {
        method: 'PUT',
        body: JSON.stringify({ hasChanges: false })
      }).catch(console.error);
    }
  }

  // Flush any buffered stream data
  if (streamTimerRef.current) {
    clearTimeout(streamTimerRef.current);
    streamTimerRef.current = null;
  }

  const remainingChunk = streamBufferRef.current;
  streamBufferRef.current = '';

  if (remainingChunk) {
    setChatMessages(prev => {
      const updated = [...prev];
      const last = updated[updated.length - 1];
      if (last && last.type === 'assistant' && !last.isToolUse && last.isStreaming) {
        last.content = last.content ? `${last.content}\n${remainingChunk}` : remainingChunk;
        last.isStreaming = false;
      } else {
        updated.push({ type: 'assistant', content: remainingChunk, timestamp: new Date(), isStreaming: false });
      }
      return updated;
    });
  }

  // Mark all streaming messages as complete
  setChatMessages(prev => prev.map(msg =>
    msg.isStreaming ? { ...msg, isStreaming: false } : msg
  ));
}

function handleClaudeStatus(latestMessage, deps) {
  const { setStreamingMessage, setStreamingThinking } = deps;

  const statusData = latestMessage.data;
  if (!statusData || typeof statusData !== 'object') return;

  if (statusData.status === 'working') {
    if (statusData.message && statusData.message !== '') {
      if (statusData.message.startsWith('Thinking')) {
        setStreamingThinking(statusData.message);
        setStreamingMessage('');
      } else {
        setStreamingMessage(statusData.message);
        setStreamingThinking('');
      }
    }
  } else {
    setStreamingMessage('');
    setStreamingThinking('');
  }
}