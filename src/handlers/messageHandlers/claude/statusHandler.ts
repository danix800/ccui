/**
 * Claude status message handler
 * Handles claude-status message type from WebSocket
 */

interface WebSocketMessage {
  sessionId?: string;
  type: string;
  data?: StatusData;
  [key: string]: any;
}

interface StatusData {
  status?: string;
  message?: string;
  [key: string]: any;
}

interface StatusHandlerDeps {
  setStreamingMessage: (message: string) => void;
  setStreamingThinking: (thinking: string) => void;
}

export function handleClaudeStatus(latestMessage: WebSocketMessage, deps: StatusHandlerDeps): void {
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
