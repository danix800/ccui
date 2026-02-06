/**
 * Claude permission request handler
 * Handles claude-permission-request message type from WebSocket
 */

export function handleClaudePermissionRequest(latestMessage, deps) {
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