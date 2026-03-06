import { z } from 'zod';

import { ContentBlockSchema } from '@shared/models/core/message.js';

// ============================================================================
// SESSION MESSAGES DTOs (API boundaries)
// ============================================================================

export const ToolResultTextPartSchema = z
  .object({
    type: z.literal('text'),
    text: z.string(),
  })
  .catchall(z.unknown());

export const ToolResultContentPartSchema = z
  .object({
    type: z.string(),
    text: z.string().optional(),
  })
  .catchall(z.unknown());

export type ToolResultTextPart = z.infer<typeof ToolResultTextPartSchema>;
export type ToolResultContentPart = z.infer<typeof ToolResultContentPartSchema>;

const ContentBlockDtoSchema = ContentBlockSchema.extend({
  // Anthropic tool_result blocks may return structured content arrays
  // (e.g. [{ type: 'text', text: '...' }]) instead of plain strings.
  content: z.union([z.string(), z.array(ToolResultContentPartSchema)]).optional(),
}).passthrough();

const SessionMessageInnerSchema = z
  .object({
    role: z.string(),
    content: z.union([z.string(), z.array(ContentBlockDtoSchema)]),
  })
  .strict();

/**
 * Canonical message DTO for session message lists.
 *
 * This is intentionally aligned with the client-side `RawMessage` shape used by
 * `convertSessionMessages` (timestamp + optional `message` + optional tool fields).
 */
export const SessionMessageDtoSchema = z
  .object({
    id: z.string().optional(),
    timestamp: z.string().optional(),
    type: z.string().optional(),
    message: SessionMessageInnerSchema.optional(),
    toolName: z.string().optional(),
    toolInput: z.unknown().optional(),
    toolCallId: z.string().optional(),
    output: z.string().optional(),
    toolUseResult: z.unknown().optional(),
  })
  .strict();

export type SessionMessageDto = z.infer<typeof SessionMessageDtoSchema>;

export const SessionMessagesResponseDtoSchema = z
  .object({
    success: z.boolean().optional(),
    messages: z.array(SessionMessageDtoSchema),
    hasMore: z.boolean().optional(),
    total: z.number().optional(),
    offset: z.number().optional(),
    limit: z.number().optional(),
    tokenUsage: z.unknown().optional(),
  })
  .strict();

export type SessionMessagesResponseDto = z.infer<typeof SessionMessagesResponseDtoSchema>;

// ============================================================================
// CURSOR SESSION DETAIL (used for cursor message conversion)
// ============================================================================

export const CursorBlobDtoSchema = z
  .object({
    id: z.string(),
    content: z.unknown(),
    sequence: z.number().optional(),
    rowid: z.number().optional(),
  })
  .strict();

export type CursorBlobDto = z.infer<typeof CursorBlobDtoSchema>;

export const CursorSessionDetailResponseSchema = z
  .object({
    success: z.boolean().optional(),
    session: z
      .object({
        id: z.string().optional(),
        projectPath: z.string().optional(),
        messages: z.array(CursorBlobDtoSchema).optional(),
      })
      .strict(),
  })
  .strict();

export type CursorSessionDetailResponse = z.infer<typeof CursorSessionDetailResponseSchema>;
