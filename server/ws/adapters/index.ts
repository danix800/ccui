import {
  onCompactionEnd,
  onCompactionStart,
  recordMessage,
  recordToolCall,
  recordTurnComplete,
} from '@server/services/context-tracking';
import { safeParseWsEvent } from '@shared/models/ws/validators';
import { isPlainRecord } from '@shared/utils/record';

import type { UnknownRecord } from '@shared/models/core/common';
import type { WsEvent } from '@shared/models/ws/events';

function getStringField(record: UnknownRecord, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
}

function extractThinkingText(value: unknown): string | null {
  if (!isPlainRecord(value)) return null;

  const directKeys = ['thinking', 'text', 'reasoning'];
  for (const key of directKeys) {
    const maybe = value[key];
    if (typeof maybe === 'string' && maybe.length > 0) return maybe;
  }

  const delta = isPlainRecord(value.delta) ? value.delta : null;
  if (delta) {
    for (const key of directKeys) {
      const maybe = delta[key];
      if (typeof maybe === 'string' && maybe.length > 0) return maybe;
    }
  }

  return null;
}

/**
 * Transform Claude provider events to unified WsEvent contract
 */
export function toWsEventFromClaude(rawEvent: unknown): WsEvent[] {
  if (!isPlainRecord(rawEvent)) {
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
      const data = isPlainRecord(event.data) ? event.data : null;

      // Detect system/status messages (compacting state) forwarded via claude-response
      if (data && data.type === 'system' && data.subtype === 'status') {
        const isCompacting = data.status === 'compacting';
        events.push({
          type: 'session.compacting',
          isCompacting,
          sessionId,
          timestamp,
        });

        // Context efficiency: two-phase compaction capture
        if (sessionId) {
          if (isCompacting) {
            onCompactionStart(sessionId);
          } else {
            const preTokens = typeof data.preTokens === 'number' ? data.preTokens : undefined;
            onCompactionEnd(sessionId, preTokens);
          }
        }
      }

      // Extract parent_tool_use_id from SDK message envelope.
      // For SDKPartialAssistantMessage / SDKAssistantMessage the field sits at the
      // top-level of the SDK message object (i.e. data.parent_tool_use_id).
      const parentToolUseId =
        data && typeof data.parent_tool_use_id === 'string' ? data.parent_tool_use_id : undefined;

      // For SDKPartialAssistantMessage, the SDK wraps stream events inside
      // { type: 'stream_event', event: <RawMessageStreamEvent>, parent_tool_use_id, ... }.
      // Unwrap: check the inner `data.event` if `data.type === 'stream_event'`.
      const innerEvent =
        data && data.type === 'stream_event' && isPlainRecord(data.event) ? data.event : null;

      // For SDKAssistantMessage { type: 'assistant', message: { content: [...] }, parent_tool_use_id }
      // we extract tool_use / text content blocks from message.content.
      const assistantMessage =
        data && data.type === 'assistant' && isPlainRecord(data.message) ? data.message : null;

      // Determine the effective event payload:
      // - If it's a stream_event wrapper, use the inner event
      // - Otherwise use data directly (handles legacy / pre-processed messages)
      const effective = innerEvent || data;

      if (
        effective &&
        effective.type === 'content_block_delta' &&
        isPlainRecord(effective.delta) &&
        effective.delta.type === 'text_delta' &&
        typeof effective.delta.text === 'string'
      ) {
        // Text streaming delta
        events.push({
          type: 'chat.delta',
          kind: 'message',
          delta: effective.delta.text,
          parentToolUseId,
          sessionId,
          timestamp,
        });
      } else if (
        effective &&
        effective.type === 'content_block_delta' &&
        isPlainRecord(effective.delta) &&
        (effective.delta.type === 'thinking_delta' || effective.delta.type === 'reasoning_delta')
      ) {
        const thinkingText = extractThinkingText(effective.delta);
        if (thinkingText) {
          events.push({
            type: 'chat.delta',
            kind: 'thinking',
            delta: thinkingText,
            parentToolUseId,
            sessionId,
            timestamp,
          });
        }
      } else if (
        effective &&
        effective.type === 'content_block_start' &&
        isPlainRecord(effective.content_block) &&
        effective.content_block.type === 'text'
      ) {
        // Start of text content block — only emit if it carries initial text.
        // Empty content_block_start events (text: '' or undefined) are common at
        // the beginning of a turn and would create phantom empty assistant messages
        // in the frontend, especially visible after a page refresh during processing.
        const blockText =
          typeof effective.content_block.text === 'string' ? effective.content_block.text : '';
        if (blockText) {
          events.push({
            type: 'chat.delta',
            kind: 'message',
            delta: blockText,
            parentToolUseId,
            sessionId,
            timestamp,
          });
        }
      } else if (
        effective &&
        effective.type === 'content_block_start' &&
        isPlainRecord(effective.content_block) &&
        (effective.content_block.type === 'thinking' ||
          effective.content_block.type === 'reasoning')
      ) {
        const thinkingText = extractThinkingText(effective.content_block);
        if (thinkingText) {
          events.push({
            type: 'chat.delta',
            kind: 'thinking',
            delta: thinkingText,
            parentToolUseId,
            sessionId,
            timestamp,
          });
        }
      } else if (
        effective &&
        effective.type === 'content_block_delta' &&
        isPlainRecord(effective.delta) &&
        effective.delta.type === 'input_json_delta'
      ) {
        // Tool call streaming (input being built)
        // For now, we'll handle this as a message delta
        events.push({
          type: 'chat.delta',
          kind: 'message',
          delta:
            typeof effective.delta.partial_json === 'string' ? effective.delta.partial_json : '',
          parentToolUseId,
          sessionId,
          timestamp,
        });
      } else if (effective && effective.type === 'tool_use') {
        // Tool call (from inner stream event)
        events.push({
          type: 'chat.tool_call',
          toolCallId: typeof effective.id === 'string' ? effective.id : '',
          toolName: typeof effective.name === 'string' ? effective.name : 'UnknownTool',
          input: effective.input ?? null,
          parentToolUseId,
          sessionId,
          timestamp,
        });
        // Context efficiency: track tool calls for turn attribution
        if (sessionId) {
          recordToolCall(
            sessionId,
            typeof effective.name === 'string' ? effective.name : 'UnknownTool'
          );
        }
      } else if (effective && effective.type === 'tool_result') {
        // Tool result (from inner stream event)
        events.push({
          type: 'chat.tool_result',
          toolCallId: typeof effective.tool_use_id === 'string' ? effective.tool_use_id : '',
          output: effective.content ?? null,
          isError: Boolean(effective.is_error),
          parentToolUseId,
          sessionId,
          timestamp,
        });
      }

      // Handle SDKAssistantMessage: extract content blocks from message.content[]
      // This handles complete assistant messages (type: 'assistant') which contain
      // tool_use and text blocks in message.content array.
      // Since SDK 0.2.x no longer sends stream_event messages, this path handles
      // both main agent and subagent assistant messages.
      if (assistantMessage && Array.isArray(assistantMessage.content)) {
        // Collect text from text blocks to emit as a single chat.message
        const textParts: string[] = [];
        const thinkingParts: string[] = [];

        for (const block of assistantMessage.content) {
          if (!isPlainRecord(block)) continue;

          if (block.type === 'text' && typeof block.text === 'string') {
            textParts.push(block.text);
          } else if (block.type === 'thinking' || block.type === 'reasoning') {
            const thinkingText = extractThinkingText(block);
            if (thinkingText) {
              thinkingParts.push(thinkingText);
            }
          } else if (block.type === 'tool_use' && typeof block.id === 'string') {
            events.push({
              type: 'chat.tool_call',
              toolCallId: block.id,
              toolName: typeof block.name === 'string' ? block.name : 'UnknownTool',
              input: block.input ?? null,
              parentToolUseId,
              sessionId,
              timestamp,
            });
            // Context efficiency: track tool calls for turn attribution
            if (sessionId) {
              recordToolCall(
                sessionId,
                typeof block.name === 'string' ? block.name : 'UnknownTool'
              );
            }
          } else if (block.type === 'tool_result' && typeof block.tool_use_id === 'string') {
            events.push({
              type: 'chat.tool_result',
              toolCallId: block.tool_use_id,
              output: block.content ?? null,
              isError: Boolean(block.is_error),
              parentToolUseId,
              sessionId,
              timestamp,
            });
          }
        }

        if (thinkingParts.length > 0) {
          events.push({
            type: 'chat.delta',
            kind: 'thinking',
            delta: thinkingParts.join('\n'),
            parentToolUseId,
            sessionId,
            timestamp,
          });
        }

        // Emit collected text as a chat.message event
        if (textParts.length > 0) {
          events.push({
            type: 'chat.message',
            role: 'assistant',
            content: textParts.join('\n'),
            parentToolUseId,
            sessionId,
            timestamp,
            // Preserve SDKAssistantMessage.uuid for resumeSessionAt (rewind)
            messageUuid: typeof data?.uuid === 'string' ? data.uuid : undefined,
          });
        }

        // Context efficiency: record turn completion with usage data
        if (sessionId && data && isPlainRecord(data.message)) {
          const usage = isPlainRecord(data.message.usage) ? data.message.usage : null;
          if (usage) {
            recordTurnComplete(sessionId, {
              inputTokens: typeof usage.input_tokens === 'number' ? usage.input_tokens : 0,
              outputTokens: typeof usage.output_tokens === 'number' ? usage.output_tokens : 0,
              cacheReadTokens:
                typeof usage.cache_read_input_tokens === 'number'
                  ? usage.cache_read_input_tokens
                  : 0,
              cacheCreationTokens:
                typeof usage.cache_creation_input_tokens === 'number'
                  ? usage.cache_creation_input_tokens
                  : 0,
            });
            recordMessage(sessionId);
          }
        }
      }

      // Handle SDKUserMessage: extract tool_result blocks from user message content.
      // This handles BOTH main session and subagent user messages.
      // Main session user messages (parentToolUseId undefined) carry tool results
      // for Agent/Task tools and other tools. Without this, tool results would only
      // appear after a page refresh (loaded from JSONL).
      if (
        data &&
        data.type === 'user' &&
        isPlainRecord(data.message) &&
        Array.isArray(data.message.content)
      ) {
        for (const block of data.message.content) {
          if (!isPlainRecord(block)) continue;
          if (block.type === 'tool_result' && typeof block.tool_use_id === 'string') {
            events.push({
              type: 'chat.tool_result',
              toolCallId: block.tool_use_id,
              output: block.content ?? null,
              isError: Boolean(block.is_error),
              parentToolUseId,
              sessionId,
              timestamp,
            });
          }
        }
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

    case 'claude-complete': {
      // Session completed — pass through response metrics if present
      const rawMetrics = (event as Record<string, unknown>).responseMetrics;
      const responseMetrics = isPlainRecord(rawMetrics)
        ? {
            ttftMs: rawMetrics.ttftMs as number,
            totalLatencyMs: rawMetrics.totalLatencyMs as number,
          }
        : undefined;
      events.push({
        type: 'session.status',
        provider: 'claude',
        isProcessing: false,
        sessionId,
        timestamp,
        ...(responseMetrics ? { responseMetrics } : {}),
      });
      break;
    }

    case 'response-metrics': {
      // Full response metrics event (sent after 'result' message with TPS)
      events.push({
        type: 'response.metrics',
        sessionId,
        ttftMs:
          typeof (event as Record<string, unknown>).ttftMs === 'number'
            ? ((event as Record<string, unknown>).ttftMs as number)
            : 0,
        tps:
          typeof (event as Record<string, unknown>).tps === 'number'
            ? ((event as Record<string, unknown>).tps as number)
            : 0,
        totalLatencyMs:
          typeof (event as Record<string, unknown>).totalLatencyMs === 'number'
            ? ((event as Record<string, unknown>).totalLatencyMs as number)
            : 0,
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
  if (!isPlainRecord(rawEvent)) {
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
      const data = isPlainRecord(event.data) ? event.data : null;

      if (
        data &&
        data.type === 'content_block_delta' &&
        isPlainRecord(data.delta) &&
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
  if (!isPlainRecord(rawEvent)) {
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
      const data = isPlainRecord(event.data) ? event.data : null;

      if (
        data &&
        data.type === 'content_block_delta' &&
        isPlainRecord(data.delta) &&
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

/**
 * Transform any raw event (provider-specific or already-contract) into
 * validated WsEvent[].
 *
 * Consolidates the pattern used by ws-connection-manager, shared-state,
 * and internal session routes so conversion logic stays in one place.
 */
export function transformToContractEvents(data: unknown): WsEvent[] {
  // 1. Already a valid contract event?
  const alreadyContract = safeParseWsEvent(data);
  if (alreadyContract.success) {
    return [alreadyContract.data];
  }

  // 2. Provider-specific raw event?
  if (!isPlainRecord(data)) return [];
  const type = typeof data.type === 'string' ? data.type : undefined;
  if (!type) return [];

  if (type.startsWith('claude-')) return toWsEventFromClaude(data);
  if (type.startsWith('cursor-')) return toWsEventFromCursor(data);
  if (type.startsWith('codex-')) return toWsEventFromCodex(data);

  // 3. Generic fallback (validates via safeParseWsEvent)
  return toWsEventFromGeneric(data);
}
