/**
 * Claude response message handler
 * Handles claude-response message type from WebSocket
 */

import { formatUsageLimitText } from '../../../utils/messageFormatting';

import type { MutableRefObject } from 'react';

interface WebSocketMessage {
  sessionId?: string;
  type: string;
  data?: any;
  isSystemInit?: boolean;
  viewSessionId?: string;
  [key: string]: any;
}

interface MessageData {
  type?: string;
  subtype?: string;
  session_id?: string;
  content?: string | ContentBlock[];
  role?: string;
  delta?: { text?: string };
  [key: string]: any;
}

interface ContentBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, any>;
  tool_use_id?: string;
  content?: string;
  is_error?: boolean;
}

interface Message {
  type: 'assistant' | 'user' | 'error' | 'tool-permission';
  content: string;
  timestamp: Date;
  isStreaming?: boolean;
  isToolUse?: boolean;
  toolName?: string;
  toolInput?: string;
  toolId?: string;
  toolResult?: {
    content: string;
    isError: boolean;
    timestamp: Date;
  } | null;
  [key: string]: any;
}

interface ResponseHandlerDeps {
  setChatMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  setCurrentSessionId: (sessionId: string) => void;
  setIsSystemSessionChange: (isChange: boolean) => void;
  currentSessionId: string | null;
  isSystemSessionChangeRef: MutableRefObject<boolean>;
  onNavigateToSession?: (sessionId: string) => void;
  decodeHtmlEntities: (text: string) => string;
  streamBufferRef: MutableRefObject<string>;
  streamTimerRef: MutableRefObject<NodeJS.Timeout | null>;
}

export function handleClaudeResponse(
  latestMessage: WebSocketMessage,
  messageData: MessageData,
  isSystemInitForView: boolean,
  deps: ResponseHandlerDeps
): void {
  const {
    setChatMessages,
    setCurrentSessionId: _setCurrentSessionId,
    setIsSystemSessionChange,
    currentSessionId,
    isSystemSessionChangeRef,
    onNavigateToSession,
    decodeHtmlEntities,
    streamBufferRef,
    streamTimerRef,
  } = deps;

  // Handle Cursor streaming format (content_block_delta / content_block_stop)
  if (messageData && typeof messageData === 'object' && messageData.type) {
    if (messageData.type === 'content_block_delta' && messageData.delta?.text) {
      // Decode HTML entities and buffer deltas
      const decodedText = decodeHtmlEntities(messageData.delta.text);
      streamBufferRef.current += decodedText;
      if (!streamTimerRef.current) {
        streamTimerRef.current = setTimeout(() => {
          const chunk = streamBufferRef.current;
          streamBufferRef.current = '';
          streamTimerRef.current = null;
          if (!chunk) return;
          setChatMessages((prev) => {
            const updated = [...prev];
            const last = updated[updated.length - 1];
            // Check if last message is a streaming assistant message
            // Also handle case where we might need to append to an empty message placeholder
            if (
              last &&
              last.type === 'assistant' &&
              !last.isToolUse &&
              (last.isStreaming || last.content === '')
            ) {
              last.content = (last.content || '') + chunk;
              last.isStreaming = true; // Ensure it's marked as streaming
            } else {
              updated.push({
                type: 'assistant',
                content: chunk,
                timestamp: new Date(),
                isStreaming: true,
              });
            }
            return updated;
          });
        }, 100);
      }
      return;
    }
    if (messageData.type === 'content_block_stop') {
      // Flush any buffered text and mark streaming message complete
      if (streamTimerRef.current) {
        clearTimeout(streamTimerRef.current);
        streamTimerRef.current = null;
      }
      const chunk = streamBufferRef.current;
      streamBufferRef.current = '';
      if (chunk) {
        setChatMessages((prev) => {
          const updated = [...prev];
          const last = updated[updated.length - 1];
          if (last && last.type === 'assistant' && !last.isToolUse && last.isStreaming) {
            last.content = (last.content || '') + chunk;
          } else {
            updated.push({
              type: 'assistant',
              content: chunk,
              timestamp: new Date(),
              isStreaming: true,
            });
          }
          return updated;
        });
      }
      setChatMessages((prev) => {
        const updated = [...prev];
        const last = updated[updated.length - 1];
        if (last && last.type === 'assistant' && last.isStreaming) {
          last.isStreaming = false;
        }
        return updated;
      });
      return;
    }
  }

  // Handle Claude CLI session duplication bug workaround
  if (
    latestMessage.data.type === 'system' &&
    latestMessage.data.subtype === 'init' &&
    latestMessage.data.session_id &&
    currentSessionId &&
    latestMessage.data.session_id !== currentSessionId &&
    isSystemInitForView
  ) {
    console.log('🔄 Claude CLI session duplication detected:', {
      originalSession: currentSessionId,
      newSession: latestMessage.data.session_id,
    });

    isSystemSessionChangeRef.current = true;
    setIsSystemSessionChange(true);

    if (onNavigateToSession) {
      onNavigateToSession(latestMessage.data.session_id);
    }
    return;
  }

  // Handle system/init for new sessions
  if (
    latestMessage.data.type === 'system' &&
    latestMessage.data.subtype === 'init' &&
    latestMessage.data.session_id &&
    !currentSessionId &&
    isSystemInitForView
  ) {
    console.log('🔄 New session init detected:', {
      newSession: latestMessage.data.session_id,
    });

    isSystemSessionChangeRef.current = true;
    setIsSystemSessionChange(true);

    if (onNavigateToSession) {
      onNavigateToSession(latestMessage.data.session_id);
    }
    return;
  }

  // For system/init messages that match current session, just ignore them
  if (
    latestMessage.data.type === 'system' &&
    latestMessage.data.subtype === 'init' &&
    latestMessage.data.session_id &&
    currentSessionId &&
    latestMessage.data.session_id === currentSessionId &&
    isSystemInitForView
  ) {
    console.log('🔄 System init message for current session, ignoring');
    return;
  }

  // Handle different types of content in the response
  if (Array.isArray(messageData.content)) {
    for (const part of messageData.content) {
      if (part.type === 'tool_use') {
        // Add tool use message
        const toolInput = part.input ? JSON.stringify(part.input, null, 2) : '';
        setChatMessages((prev) => {
          const exists = prev.some((msg) => msg.isToolUse && msg.toolId === part.id);
          if (exists) {
            return prev;
          }
          return [
            ...prev,
            {
              type: 'assistant',
              content: '',
              timestamp: new Date(),
              isToolUse: true,
              toolName: part.name,
              toolInput: toolInput,
              toolId: part.id,
              toolResult: null,
            },
          ];
        });
      } else if (part.type === 'text' && part.text?.trim()) {
        let content = decodeHtmlEntities(part.text);
        content = formatUsageLimitText(content);

        setChatMessages((prev) => {
          const now = Date.now();
          const exists = prev.some(
            (msg) =>
              msg.type === 'assistant' &&
              !msg.isToolUse &&
              msg.content === content &&
              msg.timestamp &&
              now - new Date(msg.timestamp).getTime() < 2000
          );
          if (exists) {
            return prev;
          }
          return [
            ...prev,
            {
              type: 'assistant',
              content: content,
              timestamp: new Date(),
            },
          ];
        });
      }
    }
  } else if (typeof messageData.content === 'string' && messageData.content.trim()) {
    let content = decodeHtmlEntities(messageData.content);
    content = formatUsageLimitText(content);

    setChatMessages((prev) => {
      const now = Date.now();
      const exists = prev.some(
        (msg) =>
          msg.type === 'assistant' &&
          !msg.isToolUse &&
          msg.content === content &&
          msg.timestamp &&
          now - new Date(msg.timestamp).getTime() < 2000
      );
      if (exists) {
        return prev;
      }
      return [
        ...prev,
        {
          type: 'assistant',
          content: content,
          timestamp: new Date(),
        },
      ];
    });
  }

  // Handle tool results from user messages
  if (messageData.role === 'user' && Array.isArray(messageData.content)) {
    for (const part of messageData.content) {
      if (part.type === 'tool_result') {
        setChatMessages((prev) =>
          prev.map((msg) => {
            if (msg.isToolUse && msg.toolId === part.tool_use_id) {
              return {
                ...msg,
                toolResult: {
                  content: part.content || '',
                  isError: part.is_error || false,
                  timestamp: new Date(),
                },
              };
            }
            return msg;
          })
        );
      }
    }
  }
}
