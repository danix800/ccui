/**
 * Claude complete message handler
 * Handles claude-complete message type from WebSocket
 */

export function handleClaudeComplete(latestMessage, deps) {
  const {
    setIsLoading,
    setCanAbortSession,
    currentSessionId,
    streamBufferRef,
    streamTimerRef,
    setChatMessages,
    setPendingPermissionRequests,
    setClaudeStatus
  } = deps;

  const completedSessionId = latestMessage.sessionId || currentSessionId || sessionStorage.getItem('pendingSessionId');

  if (completedSessionId) {
    sessionStorage.removeItem('pendingSessionId');
  }

  setIsLoading(false);
  setCanAbortSession(false);

  // Clear any pending permission requests for the completed session
  // This handles edge cases where a permission request wasn't properly cleaned up
  if (completedSessionId) {
    setPendingPermissionRequests(prev =>
      prev.filter(req => req.sessionId !== completedSessionId)
    );
  }

  // Clear Claude status
  if (setClaudeStatus) {
    setClaudeStatus(null);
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