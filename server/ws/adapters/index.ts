import { safeParseWsEvent } from '@shared/models/ws/validators.js';

import type { UnknownRecord } from '../../utils/unknown-record.js';
import type { WsEvent } from '@shared/models/ws/events.js';

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getStringField(record: UnknownRecord, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
}

/**
 * Transform Claude provider events to unified WsEvent contract
 */
export function toWsEventFromClaude(rawEvent: unknown): WsEvent[] {
  if (!isRecord(rawEvent)) {
    return [];
  }

  const event = rawEvent;
  const events: WsEvent[] = [];
  const timestamp = Date.now();

  // Extract sessionId from the event
  const sessionId = getStringField(event, 'sessionId') || undefined;
  const type = getStringField(event, 'type');
  if (!type) return [];

  switch (type) {
    case 'claude-response': {
      // Handle Claude streaming response
      const data = isRecord(event.data) ? event.data : null;

      if (
        data &&
        data.type === 'content_block_delta' &&
        isRecord(data.delta) &&
        data.delta.type === 'text_delta' &&
        typeof data.delta.text === 'string'
      ) {
        // Text streaming delta
        events.push({
          type: 'chat.delta',
          kind: 'message',
          delta: data.delta.text,
          sessionId,
          timestamp,
        });
      } else if (
        data &&
        data.type === 'content_block_start' &&
        isRecord(data.content_block) &&
        data.content_block.type === 'text'
      ) {
        // Start of text content block - could be empty delta
        events.push({
          type: 'chat.delta',
          kind: 'message',
          delta: typeof data.content_block.text === 'string' ? data.content_block.text : '',
          sessionId,
          timestamp,
        });
      } else if (
        data &&
        data.type === 'content_block_delta' &&
        isRecord(data.delta) &&
        data.delta.type === 'input_json_delta'
      ) {
        // Tool call streaming (input being built)
        // For now, we'll handle this as a message delta
        events.push({
          type: 'chat.delta',
          kind: 'message',
          delta: typeof data.delta.partial_json === 'string' ? data.delta.partial_json : '',
          sessionId,
          timestamp,
        });
      } else if (data && data.type === 'tool_use') {
        // Tool call
        events.push({
          type: 'chat.tool_call',
          toolCallId: typeof data.id === 'string' ? data.id : '',
          toolName: typeof data.name === 'string' ? data.name : 'UnknownTool',
          input: data.input ?? null,
          sessionId,
          timestamp,
        });
      } else if (data && data.type === 'tool_result') {
        // Tool result
        events.push({
          type: 'chat.tool_result',
          toolCallId: typeof data.tool_use_id === 'string' ? data.tool_use_id : '',
          output: data.content ?? null,
          isError: Boolean(data.is_error),
          sessionId,
          timestamp,
        });
      }
      break;
    }

    case 'claude-permission-request': {
      events.push({
        type: 'permission.request',
        provider: 'claude',
        requestId: getStringField(event, 'requestId') || getStringField(event, 'id') || '',
        toolName: getStringField(event, 'toolName') || 'UnknownTool',
        input: event.input ?? event.data ?? null,
        fileBasedHook: Boolean(event.fileBasedHook),
        sessionId,
        timestamp,
      });
      break;
    }

    case 'claude-permission-cancelled': {
      events.push({
        type: 'permission.cancelled',
        provider: 'claude',
        requestId: getStringField(event, 'requestId') || getStringField(event, 'id') || '',
        reason: getStringField(event, 'reason'),
        sessionId,
        timestamp,
      });
      break;
    }

    case 'claude-permission-auto-allowed': {
      events.push({
        type: 'permission.auto_allowed',
        provider: 'claude',
        toolName: getStringField(event, 'toolName') || 'UnknownTool',
        reason: getStringField(event, 'reason'),
        sessionId,
        timestamp,
      });
      break;
    }

    case 'claude-permission-auto-denied': {
      events.push({
        type: 'permission.auto_denied',
        provider: 'claude',
        toolName: getStringField(event, 'toolName') || 'UnknownTool',
        reason: getStringField(event, 'reason'),
        sessionId,
        timestamp,
      });
      break;
    }

    case 'claude-permission-timeout-fallback': {
      events.push({
        type: 'permission.timeout_fallback',
        provider: 'claude',
        originalRequestId:
          getStringField(event, 'originalRequestId') || getStringField(event, 'requestId') || '',
        toolName: getStringField(event, 'toolName'),
        message: getStringField(event, 'message'),
        sessionId,
        timestamp,
      });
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
        error: getStringField(event, 'error') || 'Unknown Claude error',
        sessionId,
        timestamp,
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
  if (!isRecord(rawEvent)) {
    return [];
  }

  const event = rawEvent;
  const events: WsEvent[] = [];
  const timestamp = Date.now();
  const sessionId = getStringField(event, 'sessionId') || undefined;
  const type = getStringField(event, 'type');
  if (!type) return [];

  switch (type) {
    case 'claude-response': {
      // Cursor normalizes to claude-response format for streaming
      const data = isRecord(event.data) ? event.data : null;

      if (
        data &&
        data.type === 'content_block_delta' &&
        isRecord(data.delta) &&
        data.delta.type === 'text_delta' &&
        typeof data.delta.text === 'string'
      ) {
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
        content: typeof event.data === 'string' ? event.data : '',
        sessionId,
        timestamp,
      });
      break;
    }

    case 'cursor-error': {
      // Cursor error
      events.push({
        type: 'error',
        error: getStringField(event, 'error') || 'Unknown Cursor error',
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
  if (!isRecord(rawEvent)) {
    return [];
  }

  const event = rawEvent;
  const events: WsEvent[] = [];
  const timestamp = Date.now();
  const sessionId = getStringField(event, 'sessionId') || undefined;
  const type = getStringField(event, 'type');
  if (!type) return [];

  switch (type) {
    case 'codex-response': {
      // Codex streaming response
      const data = isRecord(event.data) ? event.data : null;

      if (
        data &&
        data.type === 'content_block_delta' &&
        isRecord(data.delta) &&
        data.delta.type === 'text_delta' &&
        typeof data.delta.text === 'string'
      ) {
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
        error: getStringField(event, 'error') || 'Unknown Codex error',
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
  const parsed = safeParseWsEvent(rawEvent);
  return parsed.success ? [parsed.data] : [];
}
