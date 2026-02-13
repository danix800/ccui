import type { WsEvent } from '../../../shared/models/ws/events.js';

/**
 * Transform Claude provider events to unified WsEvent contract
 */
export function toWsEventFromClaude(rawEvent: unknown): WsEvent[] {
  if (!rawEvent || typeof rawEvent !== 'object') {
    return [];
  }

  const event = rawEvent as any;
  const events: WsEvent[] = [];
  const timestamp = Date.now();

  // Extract sessionId from the event
  const sessionId = event.sessionId || undefined;

  switch (event.type) {
    case 'claude-response': {
      // Handle Claude streaming response
      const data = event.data;

      if (data?.type === 'content_block_delta' && data.delta?.type === 'text_delta') {
        // Text streaming delta
        events.push({
          type: 'chat.delta',
          kind: 'message',
          delta: data.delta.text,
          sessionId,
          timestamp,
        });
      } else if (data?.type === 'content_block_start' && data.content_block?.type === 'text') {
        // Start of text content block - could be empty delta
        events.push({
          type: 'chat.delta',
          kind: 'message',
          delta: data.content_block.text || '',
          sessionId,
          timestamp,
        });
      } else if (data?.type === 'content_block_delta' && data.delta?.type === 'input_json_delta') {
        // Tool call streaming (input being built)
        // For now, we'll handle this as a message delta
        events.push({
          type: 'chat.delta',
          kind: 'message',
          delta: data.delta.partial_json || '',
          sessionId,
          timestamp,
        });
      } else if (data?.type === 'tool_use') {
        // Tool call
        events.push({
          type: 'chat.tool_call',
          toolCallId: data.id,
          toolName: data.name,
          input: data.input,
          sessionId,
          timestamp,
        });
      } else if (data?.type === 'tool_result') {
        // Tool result
        events.push({
          type: 'chat.tool_result',
          toolCallId: data.tool_use_id,
          output: data.content,
          isError: data.is_error || false,
          sessionId,
          timestamp,
        });
      }
      break;
    }

    case 'claude-complete': {
      // Session completed
      events.push({
        type: 'session.status',
        provider: 'claude',
        isProcessing: false,
        sessionId,
        timestamp,
      });
      break;
    }

    case 'claude-error': {
      // Error event
      events.push({
        type: 'error',
        error: event.error || 'Unknown Claude error',
        sessionId,
        timestamp,
      });
      break;
    }

    case 'token-budget': {
      // Token budget update
      const data = event.data || {};
      events.push({
        type: 'token.budget',
        used: data.used || 0,
        limit: data.limit || data.total || 0,
        remaining: Math.max(0, (data.limit || data.total || 0) - (data.used || 0)),
        sessionId,
        timestamp,
      });
      break;
    }

    case 'user-message': {
      // User message
      events.push({
        type: 'chat.message',
        role: 'user',
        content: event.content || '',
        sessionId,
        timestamp: event.timestamp || timestamp,
      });
      break;
    }
  }

  return events;
}

/**
 * Transform Cursor provider events to unified WsEvent contract
 */
export function toWsEventFromCursor(rawEvent: unknown): WsEvent[] {
  if (!rawEvent || typeof rawEvent !== 'object') {
    return [];
  }

  const event = rawEvent as any;
  const events: WsEvent[] = [];
  const timestamp = Date.now();
  const sessionId = event.sessionId || undefined;

  switch (event.type) {
    case 'claude-response': {
      // Cursor normalizes to claude-response format for streaming
      const data = event.data;

      if (data?.type === 'content_block_delta' && data.delta?.type === 'text_delta') {
        events.push({
          type: 'chat.delta',
          kind: 'message',
          delta: data.delta.text,
          sessionId,
          timestamp,
        });
      }
      break;
    }

    case 'cursor-system': {
      // System message from cursor
      events.push({
        type: 'chat.message',
        role: 'system',
        content: typeof event.data === 'string' ? event.data : JSON.stringify(event.data),
        sessionId,
        timestamp,
      });
      break;
    }

    case 'cursor-user': {
      // User message from cursor
      events.push({
        type: 'chat.message',
        role: 'user',
        content: typeof event.data === 'string' ? event.data : JSON.stringify(event.data),
        sessionId,
        timestamp,
      });
      break;
    }

    case 'cursor-result': {
      // Cursor command result
      events.push({
        type: 'chat.message',
        role: 'assistant',
        content: typeof event.data === 'string' ? event.data : JSON.stringify(event.data),
        sessionId,
        timestamp,
      });
      break;
    }

    case 'cursor-output': {
      // Raw cursor output
      events.push({
        type: 'chat.message',
        role: 'assistant',
        content: event.data || '',
        sessionId,
        timestamp,
      });
      break;
    }

    case 'cursor-error': {
      // Cursor error
      events.push({
        type: 'error',
        error: event.error || 'Unknown Cursor error',
        sessionId,
        timestamp,
      });
      break;
    }

    case 'claude-complete': {
      // Session completed (Cursor reuses claude-complete)
      events.push({
        type: 'session.status',
        provider: 'cursor',
        isProcessing: false,
        sessionId,
        timestamp,
      });
      break;
    }
  }

  return events;
}

/**
 * Transform Codex provider events to unified WsEvent contract
 */
export function toWsEventFromCodex(rawEvent: unknown): WsEvent[] {
  if (!rawEvent || typeof rawEvent !== 'object') {
    return [];
  }

  const event = rawEvent as any;
  const events: WsEvent[] = [];
  const timestamp = Date.now();
  const sessionId = event.sessionId || undefined;

  switch (event.type) {
    case 'codex-response': {
      // Codex streaming response
      const data = event.data;

      if (data?.type === 'content_block_delta' && data.delta?.type === 'text_delta') {
        events.push({
          type: 'chat.delta',
          kind: 'message',
          delta: data.delta.text,
          sessionId,
          timestamp,
        });
      }
      break;
    }

    case 'codex-complete': {
      // Codex session completed
      events.push({
        type: 'session.status',
        provider: 'codex',
        isProcessing: false,
        sessionId,
        timestamp,
      });
      break;
    }

    case 'codex-error': {
      // Codex error
      events.push({
        type: 'error',
        error: event.error || 'Unknown Codex error',
        sessionId,
        timestamp,
      });
      break;
    }

    case 'token-budget': {
      // Token budget from Codex
      const data = event.data || {};
      events.push({
        type: 'token.budget',
        used: data.used || 0,
        limit: data.total || 200000,
        remaining: Math.max(0, (data.total || 200000) - (data.used || 0)),
        sessionId,
        timestamp,
      });
      break;
    }
  }

  return events;
}

/**
 * Transform generic session status events to unified WsEvent contract
 */
export function toWsEventFromGeneric(rawEvent: unknown): WsEvent[] {
  if (!rawEvent || typeof rawEvent !== 'object') {
    return [];
  }

  const event = rawEvent as any;
  const events: WsEvent[] = [];
  const timestamp = Date.now();
  const sessionId = event.sessionId || undefined;

  switch (event.type) {
    case 'session-status': {
      // Generic session status
      events.push({
        type: 'session.status',
        provider: event.provider || 'claude',
        isProcessing: event.isProcessing || false,
        sessionId,
        timestamp,
      });
      break;
    }

    case 'session-aborted': {
      // Session was aborted
      events.push({
        type: 'session.status',
        provider: event.provider || 'claude',
        isProcessing: false,
        sessionId,
        timestamp,
      });
      break;
    }

    case 'error': {
      // Generic error
      events.push({
        type: 'error',
        error: event.error || 'Unknown error',
        sessionId,
        timestamp,
      });
      break;
    }

    case 'projects-updated':
    case 'projects_updated': {
      // Projects updated (no provider-specific data)
      // Handle both hyphen and underscore variants
      events.push({
        type: 'projects.updated',
        sessionId,
        timestamp,
      });
      break;
    }

    case 'loading_progress': {
      // Loading progress events
      events.push({
        type: 'system.progress',
        progress: event.progress || 0,
        step: event.step || '',
        loadId: event.loadId,
        total: event.total,
        current: event.current,
        sessionId,
        timestamp,
      });
      break;
    }
  }

  return events;
}
