/**
 * Claude error message handler
 * Handles claude-error message type from WebSocket
 */

export function handleClaudeError(latestMessage, deps) {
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