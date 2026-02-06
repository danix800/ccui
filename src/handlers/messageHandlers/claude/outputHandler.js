/**
 * Claude output message handler
 * Handles claude-output message type from WebSocket
 */

export function handleClaudeOutput(latestMessage, deps) {
  const { setChatMessages, streamBufferRef, streamTimerRef } = deps;

  const cleaned = String(latestMessage.data || '');
  if (cleaned.trim()) {
    streamBufferRef.current += (streamBufferRef.current ? `\n${cleaned}` : cleaned);
    if (!streamTimerRef.current) {
      streamTimerRef.current = setTimeout(() => {
        const chunk = streamBufferRef.current;
        streamBufferRef.current = '';
        streamTimerRef.current = null;
        if (!chunk) return;
        setChatMessages(prev => {
          const updated = [...prev];
          const last = updated[updated.length - 1];
          if (last && last.type === 'assistant' && !last.isToolUse && last.isStreaming) {
            last.content = last.content ? `${last.content}\n${chunk}` : chunk;
          } else {
            updated.push({ type: 'assistant', content: chunk, timestamp: new Date(), isStreaming: true });
          }
          return updated;
        });
      }, 100);
    }
  }
}