/**
 * Claude interactive prompt message handler
 * Handles claude-interactive-prompt message type from WebSocket
 */

interface WebSocketMessage {
  sessionId?: string;
  type: string;
  data?: string;
  [key: string]: any;
}

interface Message {
  type: 'assistant' | 'user' | 'error' | 'tool-permission';
  content: string;
  timestamp: Date;
  isInteractivePrompt?: boolean;
  [key: string]: any;
}

interface InteractivePromptHandlerDeps {
  setChatMessages: React.Dispatch<React.SetStateAction<Message[]>>;
}

export function handleClaudeInteractivePrompt(
  latestMessage: WebSocketMessage,
  deps: InteractivePromptHandlerDeps
): void {
  const { setChatMessages } = deps;

  setChatMessages((prev) => [
    ...prev,
    {
      type: 'assistant',
      content: latestMessage.data || '',
      timestamp: new Date(),
      isInteractivePrompt: true,
    },
  ]);
}
