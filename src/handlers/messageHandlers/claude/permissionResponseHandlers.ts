/**
 * Claude permission response handlers
 * Handles permission approved/denied/timeout/cancelled message types from WebSocket
 */

interface WebSocketMessage {
  sessionId?: string;
  type: string;
  data?: any;
  requestId?: string;
  toolName?: string;
  input?: Record<string, any>;
  decision?: string;
  [key: string]: any;
}

interface Message {
  type: 'assistant' | 'user' | 'error' | 'tool-permission';
  content: string;
  timestamp: Date;
  requestId?: string;
  status?: string;
  autoReason?: string;
  [key: string]: any;
}

interface PermissionRequest {
  requestId: string;
  [key: string]: any;
}

interface PermissionResponseHandlerDeps {
  setChatMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  setPendingPermissionRequests: React.Dispatch<React.SetStateAction<PermissionRequest[]>>;
  setIsLoading?: (loading: boolean) => void;
}

export function handleClaudePermissionApproved(
  latestMessage: WebSocketMessage,
  deps: PermissionResponseHandlerDeps
): void {
  const { setChatMessages, setPendingPermissionRequests } = deps;

  console.log('[DEBUG] Permission approved:', latestMessage.requestId);

  setChatMessages((prev) =>
    prev.map((msg) => {
      if (msg.type === 'tool-permission' && msg.requestId === latestMessage.requestId) {
        return { ...msg, status: 'approved' };
      }
      return msg;
    })
  );

  setPendingPermissionRequests((prev) =>
    prev.filter((req) => req.requestId !== latestMessage.requestId)
  );
}

export function handleClaudePermissionDenied(
  latestMessage: WebSocketMessage,
  deps: PermissionResponseHandlerDeps
): void {
  const { setChatMessages, setPendingPermissionRequests, setIsLoading } = deps;

  console.log('[DEBUG] Permission denied:', latestMessage.requestId);

  setChatMessages((prev) =>
    prev.map((msg) => {
      if (msg.type === 'tool-permission' && msg.requestId === latestMessage.requestId) {
        return { ...msg, status: 'denied' };
      }
      return msg;
    })
  );

  setPendingPermissionRequests((prev) =>
    prev.filter((req) => req.requestId !== latestMessage.requestId)
  );

  if (setIsLoading) {
    setIsLoading(false);
  }
}

export function handleClaudePermissionTimeoutFallback(
  latestMessage: WebSocketMessage,
  deps: PermissionResponseHandlerDeps
): void {
  const { setChatMessages, setIsLoading } = deps;

  console.log('[DEBUG] Permission timeout fallback - using auto-allowed decision');

  const { requestId, decision } = latestMessage;

  setChatMessages((prev) =>
    prev.map((msg) => {
      if (msg.type === 'tool-permission' && msg.requestId === requestId) {
        return {
          ...msg,
          status: 'auto-' + decision,
          autoReason: `Timeout - auto-${decision} based on tool safety`,
        };
      }
      return msg;
    })
  );

  if (decision === 'denied' && setIsLoading) {
    setIsLoading(false);
  }
}

export function handleClaudePermissionCancelled(
  latestMessage: WebSocketMessage,
  deps: PermissionResponseHandlerDeps
): void {
  const { setChatMessages, setPendingPermissionRequests, setIsLoading } = deps;

  console.log('[DEBUG] Permission cancelled:', latestMessage.requestId);

  setChatMessages((prev) =>
    prev.map((msg) => {
      if (msg.type === 'tool-permission' && msg.requestId === latestMessage.requestId) {
        return { ...msg, status: 'cancelled' };
      }
      return msg;
    })
  );

  setPendingPermissionRequests((prev) =>
    prev.filter((req) => req.requestId !== latestMessage.requestId)
  );

  if (setIsLoading) {
    setIsLoading(false);
  }
}
