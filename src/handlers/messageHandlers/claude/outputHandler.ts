/**
 * Claude output message handler
 * Handles claude-output message type from WebSocket
 */

import type { MutableRefObject } from 'react';

interface WebSocketMessage {
  sessionId?: string;
  type: string;
  data?: string | any;
  [key: string]: any;
}

interface Message {
  type: 'assistant' | 'user' | 'error' | 'tool-permission';
  content: string;
  timestamp: Date;
  isStreaming?: boolean;
  isToolUse?: boolean;
  [key: string]: any;
}

interface OutputHandlerDeps {
  setChatMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  streamBufferRef: MutableRefObject<string>;
  streamTimerRef: MutableRefObject<NodeJS.Timeout | null>;
}

export function handleClaudeOutput(latestMessage: WebSocketMessage, deps: OutputHandlerDeps): void {
  const { setChatMessages, streamBufferRef, streamTimerRef } = deps;

  const cleaned = String(latestMessage.data || '');
  if (cleaned.trim()) {
    streamBufferRef.current += streamBufferRef.current ? `\n${cleaned}` : cleaned;
    if (!streamTimerRef.current) {
      streamTimerRef.current = setTimeout(() => {
        const chunk = streamBufferRef.current;
        streamBufferRef.current = '';
        streamTimerRef.current = null;
        if (!chunk) return;
        setChatMessages((prev) => {
          const updated = [...prev];
          const last = updated[updated.length - 1];
          if (last && last.type === 'assistant' && !last.isToolUse && last.isStreaming) {
            last.content = last.content ? `${last.content}\n${chunk}` : chunk;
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
  }
}
