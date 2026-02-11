/**
 * Codex message handlers
 * Handles all codex-* message types from WebSocket
 */

import { CodexMessage, MessageHandlerDeps, ChatMessage } from '../../types/messageHandlers';

export function handleCodexMessages(latestMessage: CodexMessage, deps: MessageHandlerDeps): void {
  const {
    setChatMessages,
    setIsLoading,
    setCanAbortSession,
    setClaudeStatus,
    setCurrentSessionId,
    setIsSystemSessionChange,
    currentSessionId,
    isSystemSessionChangeRef,
    onSessionInactive,
    onSessionNotProcessing,
    onNavigateToSession,
    decodeHtmlEntities,
  } = deps;

  switch (latestMessage.type) {
    case 'codex-response':
      handleCodexResponse(latestMessage, deps);
      break;

    case 'codex-complete':
      handleCodexComplete(latestMessage, deps);
      break;

    case 'codex-error':
      handleCodexError(latestMessage, deps);
      break;
  }
}

function handleCodexResponse(latestMessage: CodexMessage, deps: MessageHandlerDeps): void {
  const { setChatMessages, setIsLoading, decodeHtmlEntities } = deps;

  const codexData = latestMessage.data;
  if (!codexData) return;

  // Handle item events
  if (codexData.type === 'item') {
    switch (codexData.itemType) {
      case 'agent_message':
        if (codexData.message?.content?.trim()) {
          const content = decodeHtmlEntities(codexData.message.content);
          setChatMessages((prev: ChatMessage[]) => [
            ...prev,
            {
              type: 'assistant',
              content: content,
              timestamp: new Date(),
            },
          ]);
        }
        break;

      case 'reasoning':
        if (codexData.message?.content?.trim()) {
          const content = decodeHtmlEntities(codexData.message.content);
          setChatMessages((prev: ChatMessage[]) => [
            ...prev,
            {
              type: 'assistant',
              content: content,
              timestamp: new Date(),
              isThinking: true,
            },
          ]);
        }
        break;

      case 'command_execution':
        if (codexData.command) {
          setChatMessages((prev: ChatMessage[]) => [
            ...prev,
            {
              type: 'assistant',
              content: '',
              timestamp: new Date(),
              isToolUse: true,
              toolName: 'Bash',
              toolInput: codexData.command,
              toolResult: codexData.output || null,
              exitCode: codexData.exitCode,
            },
          ]);
        }
        break;

      case 'file_change':
        if (codexData.changes?.length && codexData.changes.length > 0) {
          const changesList = codexData.changes.map((c) => `${c.kind}: ${c.path}`).join('\n');
          setChatMessages((prev: ChatMessage[]) => [
            ...prev,
            {
              type: 'assistant',
              content: '',
              timestamp: new Date(),
              isToolUse: true,
              toolName: 'FileChanges',
              toolInput: changesList,
              toolResult: `Status: ${codexData.status}`,
            },
          ]);
        }
        break;

      case 'mcp_tool_call':
        setChatMessages((prev: ChatMessage[]) => [
          ...prev,
          {
            type: 'assistant',
            content: '',
            timestamp: new Date(),
            isToolUse: true,
            toolName: `${codexData.server}:${codexData.tool}`,
            toolInput: JSON.stringify(codexData.arguments, null, 2),
            toolResult: codexData.result
              ? JSON.stringify(codexData.result, null, 2)
              : codexData.error?.message || null,
          },
        ]);
        break;

      case 'error':
        if (codexData.message?.content) {
          setChatMessages((prev: ChatMessage[]) => [
            ...prev,
            {
              type: 'error',
              content: codexData?.message?.content || '',
              timestamp: new Date(),
            },
          ]);
        }
        break;

      default:
        console.log('[Codex] Unhandled item type:', codexData.itemType, codexData);
    }
  }

  // Handle turn complete
  if (codexData.type === 'turn_complete') {
    setIsLoading(false);
  }

  // Handle turn failed
  if (codexData.type === 'turn_failed') {
    setIsLoading(false);
    setChatMessages((prev: ChatMessage[]) => [
      ...prev,
      {
        type: 'error',
        content: codexData.error?.message || 'Turn failed',
        timestamp: new Date(),
      },
    ]);
  }
}

function handleCodexComplete(latestMessage: CodexMessage, deps: MessageHandlerDeps): void {
  const {
    setIsLoading,
    setCanAbortSession,
    setClaudeStatus,
    setCurrentSessionId,
    setIsSystemSessionChange,
    currentSessionId,
    isSystemSessionChangeRef,
    onSessionInactive,
    onSessionNotProcessing,
    onNavigateToSession,
  } = deps;

  const codexCompletedSessionId =
    latestMessage.sessionId || currentSessionId || sessionStorage.getItem('pendingSessionId');

  // Update UI state
  if (
    codexCompletedSessionId === currentSessionId ||
    !currentSessionId ||
    !codexCompletedSessionId
  ) {
    setIsLoading(false);
    setCanAbortSession(false);
    setClaudeStatus(null);
  }

  // Mark session as inactive
  if (codexCompletedSessionId) {
    if (onSessionInactive) {
      onSessionInactive(codexCompletedSessionId);
    }
    if (onSessionNotProcessing) {
      onSessionNotProcessing(codexCompletedSessionId);
    }
  }

  // Handle pending session ID
  const codexPendingSessionId = sessionStorage.getItem('pendingSessionId');
  const codexActualSessionId = latestMessage.actualSessionId || codexPendingSessionId;

  if (codexPendingSessionId && !currentSessionId) {
    setCurrentSessionId(codexActualSessionId);
    isSystemSessionChangeRef.current = true;
    setIsSystemSessionChange(true);

    if (onNavigateToSession) {
      onNavigateToSession(codexActualSessionId || '');
    }

    sessionStorage.removeItem('pendingSessionId');
    console.log('Codex session complete, ID set to:', codexPendingSessionId);
  }
}

function handleCodexError(latestMessage: CodexMessage, deps: MessageHandlerDeps): void {
  const { setIsLoading, setCanAbortSession, setClaudeStatus, setChatMessages } = deps;

  setIsLoading(false);
  setCanAbortSession(false);
  setClaudeStatus(null);

  setChatMessages((prev: ChatMessage[]) => [
    ...prev,
    {
      type: 'error',
      content: latestMessage.error || 'An error occurred with Codex',
      timestamp: new Date(),
    },
  ]);
}
