/**
 * Claude complete message handler
 * Handles claude-complete message type from WebSocket
 */

export function handleClaudeComplete(latestMessage, deps) {
  const {
    setIsLoading,
    setCanAbortSession,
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

  // Update hasChanges via API only (selectedSession is a prop, not local state)
  if (completedSessionId && selectedSession?.id === completedSessionId) {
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