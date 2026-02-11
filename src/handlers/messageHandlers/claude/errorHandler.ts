/**
 * Claude error message handler
 * Handles claude-error message type from WebSocket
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
  [key: string]: any;
}

interface PermissionRequest {
  sessionId: string;
  requestId: string;
  [key: string]: any;
}

interface ErrorHandlerDeps {
  setIsLoading: (loading: boolean) => void;
  setCanAbortSession: (canAbort: boolean) => void;
  setChatMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  setPendingPermissionRequests: React.Dispatch<React.SetStateAction<PermissionRequest[]>>;
  setClaudeStatus?: (status: any) => void;
}

export function handleClaudeError(latestMessage: WebSocketMessage, deps: ErrorHandlerDeps): void {
  const {
    setIsLoading,
    setCanAbortSession,
    setChatMessages,
    setPendingPermissionRequests,
    setClaudeStatus,
  } = deps;

  setIsLoading(false);
  setCanAbortSession(false);

  // Clear any pending permission requests for the session that errored
  // This prevents stale permission banners from lingering after errors like "Stream closed"
  const errorSessionId = latestMessage.sessionId;
  if (errorSessionId) {
    setPendingPermissionRequests((prev) => prev.filter((req) => req.sessionId !== errorSessionId));
  } else {
    // If no session ID, clear all pending requests as a fallback
    setPendingPermissionRequests([]);
  }

  // Clear Claude status
  if (setClaudeStatus) {
    setClaudeStatus(null);
  }

  if (latestMessage.data && latestMessage.data.trim()) {
    setChatMessages((prev) => [
      ...prev,
      {
        type: 'error' as const,
        content: latestMessage.data || '',
        timestamp: new Date(),
      },
    ]);
  }
}
