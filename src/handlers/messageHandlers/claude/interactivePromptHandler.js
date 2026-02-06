/**
 * Claude interactive prompt message handler
 * Handles claude-interactive-prompt message type from WebSocket
 */

export function handleClaudeInteractivePrompt(latestMessage, deps) {
  const { setChatMessages } = deps;

  setChatMessages(prev => [...prev, {
    type: 'assistant',
    content: latestMessage.data,
    timestamp: new Date(),
    isInteractivePrompt: true
  }]);
}