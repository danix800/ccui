/**
 * Claude status message handler
 * Handles claude-status message type from WebSocket
 */

export function handleClaudeStatus(latestMessage, deps) {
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