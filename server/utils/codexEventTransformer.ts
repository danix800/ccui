/**
 * Codex Event Transformer Utility
 * ================================
 *
 * Transforms Codex SDK events to WebSocket message format.
 * Extracted from openai-codex.js to separate concerns.
 */

import type { UnknownRecord } from '../../shared/models/core/common.js';

// SDK Event Types
interface SDKEvent {
  type: string;
  item?: SDKItem;
  usage?: unknown;
  error?: unknown;
  id?: string;
  message?: string;
}

interface SDKItem {
  type: string;
  text?: string;
  command?: string;
  aggregated_output?: string;
  exit_code?: number;
  status?: string;
  changes?: unknown[];
  server?: string;
  tool?: string;
  arguments?: unknown;
  result?: unknown;
  error?: unknown;
  query?: string;
  items?: unknown[];
  message?: string;
}

// WebSocket Message Types
interface BaseWebSocketMessage {
  type: string;
}

interface ItemMessage extends BaseWebSocketMessage {
  type: 'item';
  itemType: string;
  message?: {
    role: string;
    content: string;
    isReasoning?: boolean;
  };
  command?: string;
  output?: string;
  exitCode?: number;
  status?: string;
  changes?: unknown[];
  server?: string;
  tool?: string;
  arguments?: unknown;
  result?: unknown;
  error?: unknown;
  query?: string;
  items?: unknown[];
  item?: unknown;
}

interface TurnStartedMessage extends BaseWebSocketMessage {
  type: 'turn_started';
}

interface TurnCompleteMessage extends BaseWebSocketMessage {
  type: 'turn_complete';
  usage?: unknown;
}

interface TurnFailedMessage extends BaseWebSocketMessage {
  type: 'turn_failed';
  error?: unknown;
}

interface ThreadStartedMessage extends BaseWebSocketMessage {
  type: 'thread_started';
  threadId?: string;
}

interface ErrorMessage extends BaseWebSocketMessage {
  type: 'error';
  message?: string;
}

interface GenericMessage extends BaseWebSocketMessage {
  data: unknown;
}

type CodexWsMessage =
  | ItemMessage
  | TurnStartedMessage
  | TurnCompleteMessage
  | TurnFailedMessage
  | ThreadStartedMessage
  | ErrorMessage
  | GenericMessage;

/**
 * Transform Codex SDK event to WebSocket message format
 * @param event - SDK event
 * @returns Transformed event for WebSocket
 */
export function transformCodexEvent(event: SDKEvent): CodexWsMessage {
  // Map SDK event types to a consistent format
  switch (event.type) {
    case 'item.started':
    case 'item.updated':
    case 'item.completed': {
      const item = event.item;
      if (!item) {
        return { type: 'item', itemType: 'unknown', item: null };
      }

      // Transform based on item type
      switch (item.type) {
        case 'agent_message':
          return {
            type: 'item',
            itemType: 'agent_message',
            message: {
              role: 'assistant',
              content: item.text || '',
            },
          };

        case 'reasoning':
          return {
            type: 'item',
            itemType: 'reasoning',
            message: {
              role: 'assistant',
              content: item.text || '',
              isReasoning: true,
            },
          };

        case 'command_execution':
          return {
            type: 'item',
            itemType: 'command_execution',
            command: item.command,
            output: item.aggregated_output,
            exitCode: item.exit_code,
            status: item.status,
          };

        case 'file_change':
          return {
            type: 'item',
            itemType: 'file_change',
            changes: item.changes,
            status: item.status,
          };

        case 'mcp_tool_call':
          return {
            type: 'item',
            itemType: 'mcp_tool_call',
            server: item.server,
            tool: item.tool,
            arguments: item.arguments,
            result: item.result,
            error: item.error,
            status: item.status,
          };

        case 'web_search':
          return {
            type: 'item',
            itemType: 'web_search',
            query: item.query,
          };

        case 'todo_list':
          return {
            type: 'item',
            itemType: 'todo_list',
            items: item.items,
          };

        case 'error':
          return {
            type: 'item',
            itemType: 'error',
            message: {
              role: 'error',
              content: item.message || '',
            },
          };

        default: {
          // Keep a stable "record-like" shape for debugging and forward compatibility.
          // Note: a spread copy keeps the value "record-like".
          const itemRecord: UnknownRecord = { ...item };
          return {
            type: 'item',
            itemType: item.type,
            item: itemRecord,
          };
        }
      }
    }

    case 'turn.started':
      return {
        type: 'turn_started',
      };

    case 'turn.completed':
      return {
        type: 'turn_complete',
        usage: event.usage,
      };

    case 'turn.failed':
      return {
        type: 'turn_failed',
        error: event.error,
      };

    case 'thread.started':
      return {
        type: 'thread_started',
        threadId: event.id,
      };

    case 'error':
      return {
        type: 'error',
        message: event.message,
      };

    default:
      return {
        type: event.type,
        data: event,
      };
  }
}
