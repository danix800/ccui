import { z } from 'zod';

import { ContentBlockSchema } from '@shared/models/core/message';

import type { Message, ContentBlock } from '@shared/models/core/message';

// ============================================================================
// STREAMING STATE
// ============================================================================

export const StreamingMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  isStreaming: z.literal(true),
  timestamp: z.string().optional(),
});

export type StreamingMessage = z.infer<typeof StreamingMessageSchema>;

export const StreamingThinkingSchema = z.object({
  content: z.string(),
  isStreaming: z.literal(true),
  timestamp: z.string().optional(),
});

export type StreamingThinking = z.infer<typeof StreamingThinkingSchema>;

// ============================================================================
// PERMISSION REQUEST
// ============================================================================

export const PermissionRequestSchema = z.object({
  id: z.string(),
  toolName: z.string(),
  input: z.record(z.string(), z.unknown()),
  timestamp: z.string(),
  status: z.enum(['pending', 'granted', 'denied']),
  responseMessage: z.string().optional(),
});

export type PermissionRequest = z.infer<typeof PermissionRequestSchema>;

// ============================================================================
// CHAT MESSAGE (View Model)
// ============================================================================

export const ChatMessageSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant', 'system', 'thinking', 'search', 'interactive_prompt']),
  content: z.union([z.string(), z.array(ContentBlockSchema)]),
  timestamp: z.string(),
  isStreaming: z.boolean().optional(),
  isThinking: z.boolean().optional(),
  toolCalls: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        input: z.record(z.string(), z.unknown()),
        result: z.string().nullable().optional(),
        isError: z.boolean().optional(),
      })
    )
    .optional(),
  permissionRequests: z.array(PermissionRequestSchema).optional(),
  metadata: z
    .object({
      sessionId: z.string().optional(),
      projectPath: z.string().optional(),
      provider: z.string().optional(),
    })
    .optional(),
});

export type ChatMessage = z.infer<typeof ChatMessageSchema>;

// ============================================================================
// TOOL INPUT/RESULT TYPES
// ============================================================================

export const ToolInputSchema = z
  .object({
    // Common tool inputs
    file_path: z.string().optional(),
    content: z.string().optional(),
    old_string: z.string().optional(),
    new_string: z.string().optional(),
    command: z.string().optional(),
    pattern: z.string().optional(),
    todos: z
      .array(
        z.object({
          content: z.string(),
          status: z.enum(['pending', 'in_progress', 'completed']),
          activeForm: z.string(),
        })
      )
      .optional(),
    // Allow additional properties for other tools
  })
  .catchall(z.unknown());

export type ToolInput = z.infer<typeof ToolInputSchema>;

export const ToolResultSchema = z
  .object({
    content: z.string().optional(),
    error: z.string().optional(),
    files: z.array(z.string()).optional(),
    matches: z
      .array(
        z.object({
          file: z.string(),
          line: z.number(),
          content: z.string(),
        })
      )
      .optional(),
    // Allow additional properties for other tool results
  })
  .catchall(z.unknown());

export type ToolResult = z.infer<typeof ToolResultSchema>;

// ============================================================================
// CHAT STATE
// ============================================================================

export const ChatStateSchema = z.object({
  messages: z.array(ChatMessageSchema),
  streamingMessage: StreamingMessageSchema.nullable(),
  streamingThinking: StreamingThinkingSchema.nullable(),
  pendingPermissionRequests: z.array(PermissionRequestSchema),
  isLoading: z.boolean(),
  isLoadingMore: z.boolean(),
  hasMoreMessages: z.boolean(),
  totalMessages: z.number(),
  messagesOffset: z.number(),
  error: z.string().nullable(),
  tokenBudget: z
    .object({
      inputTokens: z.number().optional(),
      outputTokens: z.number().optional(),
      totalTokens: z.number().optional(),
    })
    .nullable(),
});

export type ChatState = z.infer<typeof ChatStateSchema>;

// ============================================================================
// MAPPERS (Domain → View)
// ============================================================================

/**
 * Convert a domain Message to a ChatMessage for UI rendering
 */
export function messageToChatMessage(message: Message): ChatMessage {
  // Extract tool calls from content blocks if present
  const toolCalls = Array.isArray(message.content)
    ? message.content
        .filter((block): block is ContentBlock => block.type === 'tool_use')
        .map((block) => ({
          id: block.id || block.tool_use_id || '',
          name: block.name || '',
          input: block.input || {},
          result: null,
          isError: false,
        }))
    : [];

  return {
    id: message.id,
    role: message.role as ChatMessage['role'],
    content: message.content,
    timestamp: message.created_at,
    toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
    metadata: {
      sessionId: message.session_id,
      projectPath: message.project_path,
    },
  };
}

/**
 * Create an initial chat state
 */
export function createInitialChatState(): ChatState {
  return {
    messages: [],
    streamingMessage: null,
    streamingThinking: null,
    pendingPermissionRequests: [],
    isLoading: false,
    isLoadingMore: false,
    hasMoreMessages: false,
    totalMessages: 0,
    messagesOffset: 0,
    error: null,
    tokenBudget: null,
  };
}
