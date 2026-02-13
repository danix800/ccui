import { z } from 'zod';

// ============================================================================
// ENUMS
// ============================================================================

export const MessageRoleSchema = z.enum(['user', 'assistant', 'system']);
export const MessageStatusSchema = z.enum(['pending', 'processing', 'handled', 'dismissed']);
export const MasterMessageTypeSchema = z.enum([
  'issue_found',
  'help_needed',
  'task_completed',
  'status_update',
  'error_report',
  'request',
]);
export const PrioritySchema = z.enum(['low', 'normal', 'high', 'urgent']);
export const IndexStatusSchema = z.enum(['pending', 'indexing', 'completed', 'failed']);

export type MessageRole = z.infer<typeof MessageRoleSchema>;
export type MessageStatus = z.infer<typeof MessageStatusSchema>;
export type MasterMessageType = z.infer<typeof MasterMessageTypeSchema>;
export type Priority = z.infer<typeof PrioritySchema>;
export type IndexStatus = z.infer<typeof IndexStatusSchema>;

// ============================================================================
// CONTENT BLOCKS
// ============================================================================

export const ContentBlockSchema = z.object({
  type: z.enum(['text', 'tool_use', 'tool_result', 'image', 'document']),
  text: z.string().optional(),
  tool_use_id: z.string().optional(),
  content: z.string().optional(),
  id: z.string().optional(),
  name: z.string().optional(),
  input: z.record(z.string(), z.unknown()).optional(),
  is_error: z.boolean().optional(),
  source: z
    .object({
      type: z.string().optional(),
      media_type: z.string().optional(),
      data: z.string().optional(),
    })
    .catchall(z.unknown())
    .optional(),
});

export type ContentBlock = z.infer<typeof ContentBlockSchema>;

// ============================================================================
// TOOL CALLS
// ============================================================================

export const ToolCallSchema = z.object({
  id: z.string(),
  type: z.literal('tool_use'),
  name: z.string(),
  input: z.record(z.string(), z.unknown()),
  result: z.string().nullable().optional(),
  isError: z.boolean().optional(),
});

export type ToolCall = z.infer<typeof ToolCallSchema>;

// ============================================================================
// MESSAGE
// ============================================================================

export const MessageSchema = z.object({
  id: z.string(),
  session_id: z.string(),
  project_path: z.string(),
  role: z.union([MessageRoleSchema, z.string()]),
  content: z.union([z.string(), z.array(ContentBlockSchema)]),
  tool_calls: z.array(ToolCallSchema).nullable().optional(),
  created_at: z.string(),
  indexed_at: z.string().optional(),
});

export type Message = z.infer<typeof MessageSchema>;

// ============================================================================
// INDEXED MESSAGE
// ============================================================================

export const IndexedMessageSchema = MessageSchema.extend({
  id: z.number().optional(),
  snippet: z.string().optional(),
  rank: z.number().optional(),
});

export type IndexedMessage = z.infer<typeof IndexedMessageSchema>;

// ============================================================================
// MASTER MESSAGE
// ============================================================================

export const MasterMessageSchema = z.object({
  id: z.number().optional(),
  from_session_id: z.string(),
  from_project_path: z.string(),
  type: z.union([MasterMessageTypeSchema, z.string()]),
  priority: z.union([PrioritySchema, z.string()]),
  summary: z.string(),
  details: z.record(z.string(), z.unknown()).nullable().optional(),
  suggested_target: z.string().nullable().optional(),
  status: z.union([MessageStatusSchema, z.string()]),
  handled_by: z.string().nullable().optional(),
  handled_at: z.string().nullable().optional(),
  response: z.string().nullable().optional(),
  created_at: z.string(),
});

export type MasterMessage = z.infer<typeof MasterMessageSchema>;

// ============================================================================
// SEARCH TYPES
// ============================================================================

export const SearchResultSchema = z.object({
  results: z.array(IndexedMessageSchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
  message: z.string().optional(),
});

export type SearchResult = z.infer<typeof SearchResultSchema>;

export const SearchOptionsSchema = z.object({
  projectPath: z.string().optional(),
  sessionId: z.string().optional(),
  role: z.union([MessageRoleSchema, z.string()]).optional(),
  limit: z.number().optional(),
  offset: z.number().optional(),
});

export type SearchOptions = z.infer<typeof SearchOptionsSchema>;

// ============================================================================
// INDEX STATUS TRACKING
// ============================================================================

export const IndexStatusTrackingSchema = z.object({
  project_path: z.string(),
  session_id: z.string(),
  last_indexed_at: z.string().nullable().optional(),
  last_message_id: z.string().nullable().optional(),
  message_count: z.number(),
  status: z.union([IndexStatusSchema, z.string()]),
  error: z.string().nullable().optional(),
});

export type IndexStatusTracking = z.infer<typeof IndexStatusTrackingSchema>;

// ============================================================================
// STATISTICS
// ============================================================================

export const MessageStatisticsSchema = z.object({
  byStatus: z
    .array(
      z.object({
        status: z.string(),
        count: z.number(),
      })
    )
    .optional(),
  pendingByPriority: z
    .array(
      z.object({
        priority: z.string(),
        count: z.number(),
      })
    )
    .optional(),
});

export type MessageStatistics = z.infer<typeof MessageStatisticsSchema>;

export const IndexStatisticsSchema = z.object({
  totalMessages: z.number(),
  totalSessions: z.number(),
  totalProjects: z.number(),
  indexingStatus: z.array(
    z.object({
      status: z.string(),
      count: z.number(),
    })
  ),
});

export type IndexStatistics = z.infer<typeof IndexStatisticsSchema>;
