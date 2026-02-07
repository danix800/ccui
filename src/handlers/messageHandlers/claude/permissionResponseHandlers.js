/**
 * Claude permission response handlers
 * Handles permission approved/denied/timeout message types from WebSocket
 */

export function handleClaudePermissionApproved(latestMessage, deps) {
  const { setChatMessages, setPendingPermissionRequests } = deps;

  console.log('[DEBUG] Permission approved:', latestMessage.requestId);

  setChatMessages(prev => prev.map(msg => {
    if (msg.type === 'tool-permission' && msg.requestId === latestMessage.requestId) {
      return { ...msg, status: 'approved' };
    }
    return msg;
  }));

  setPendingPermissionRequests(prev =>
    prev.filter(req => req.requestId !== latestMessage.requestId)
  );
}

export function handleClaudePermissionDenied(latestMessage, deps) {
  const { setChatMessages, setPendingPermissionRequests, setIsLoading } = deps;

  console.log('[DEBUG] Permission denied:', latestMessage.requestId);

  setChatMessages(prev => prev.map(msg => {
    if (msg.type === 'tool-permission' && msg.requestId === latestMessage.requestId) {
      return { ...msg, status: 'denied' };
    }
    return msg;
  }));

  setPendingPermissionRequests(prev =>
    prev.filter(req => req.requestId !== latestMessage.requestId)
  );

  setIsLoading(false);
}

export function handleClaudePermissionTimeoutFallback(latestMessage, deps) {
  const { setChatMessages, setIsLoading } = deps;

  console.log('[DEBUG] Permission timeout fallback - using auto-allowed decision');

  const { requestId, toolName, input, decision } = latestMessage;

  setChatMessages(prev => prev.map(msg => {
    if (msg.type === 'tool-permission' && msg.requestId === requestId) {
      return {
        ...msg,
        status: 'auto-' + decision,
        autoReason: `Timeout - auto-${decision} based on tool safety`
      };
    }
    return msg;
  }));

  if (decision === 'denied') {
    setIsLoading(false);
  }
}

export function handleClaudePermissionCancelled(latestMessage, deps) {
  const { setChatMessages, setPendingPermissionRequests, setIsLoading } = deps;

  console.log('[DEBUG] Permission cancelled:', latestMessage.requestId);

  setChatMessages(prev => prev.map(msg => {
    if (msg.type === 'tool-permission' && msg.requestId === latestMessage.requestId) {
      return { ...msg, status: 'cancelled' };
    }
    return msg;
  }));

  setPendingPermissionRequests(prev =>
    prev.filter(req => req.requestId !== latestMessage.requestId)
  );

  setIsLoading(false);
}