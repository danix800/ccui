/**
 * Claude error message handler
 * Handles claude-error message type from WebSocket
 */

export function handleClaudeError(latestMessage, deps) {
  const { setIsLoading, setCanAbortSession, setChatMessages, setPendingPermissionRequests, setClaudeStatus } = deps;

  setIsLoading(false);
  setCanAbortSession(false);

  // Clear any pending permission requests for the session that errored
  // This prevents stale permission banners from lingering after errors like "Stream closed"
  const errorSessionId = latestMessage.sessionId;
  if (errorSessionId) {
    setPendingPermissionRequests(prev =>
      prev.filter(req => req.sessionId !== errorSessionId)
    );
  } else {
    // If no session ID, clear all pending requests as a fallback
    setPendingPermissionRequests([]);
  }

  // Clear Claude status
  if (setClaudeStatus) {
    setClaudeStatus(null);
  }

  if (latestMessage.data && latestMessage.data.trim()) {
    setChatMessages(prev => [...prev, {
      type: 'error',
      content: latestMessage.data,
      timestamp: new Date()
    }]);
  }
}