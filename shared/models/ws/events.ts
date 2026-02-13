import { z } from 'zod';

// ============================================================================
// BASE EVENT
// ============================================================================

export const WsBaseEventSchema = z.object({
  sessionId: z.string().optional(),
  timestamp: z.number().optional(),
});

// ============================================================================
// CHAT EVENTS
// ============================================================================

export const WsChatDeltaEventSchema = WsBaseEventSchema.extend({
  type: z.literal('chat.delta'),
  kind: z.enum(['message', 'thinking']),
  delta: z.string(),
});

export const WsChatMessageEventSchema = WsBaseEventSchema.extend({
  type: z.literal('chat.message'),
  role: z.enum(['user', 'assistant', 'system']),
  content: z.string(),
});

export const WsChatToolCallEventSchema = WsBaseEventSchema.extend({
  type: z.literal('chat.tool_call'),
  toolCallId: z.string(),
  toolName: z.string(),
  input: z.unknown(),
});

export const WsChatToolResultEventSchema = WsBaseEventSchema.extend({
  type: z.literal('chat.tool_result'),
  toolCallId: z.string(),
  output: z.unknown(),
  isError: z.boolean(),
});

// ============================================================================
// SESSION EVENTS
// ============================================================================

export const WsSessionStatusEventSchema = WsBaseEventSchema.extend({
  type: z.literal('session.status'),
  provider: z.enum(['claude', 'cursor', 'codex']),
  isProcessing: z.boolean(),
});

// ============================================================================
// PROJECT EVENTS
// ============================================================================

export const WsProjectsUpdatedEventSchema = WsBaseEventSchema.extend({
  type: z.literal('projects.updated'),
  changedFile: z.string().optional(),
  projects: z.array(z.unknown()).optional(),
});

// ============================================================================
// TOKEN BUDGET EVENTS
// ============================================================================

export const WsTokenBudgetEventSchema = WsBaseEventSchema.extend({
  type: z.literal('token.budget'),
  used: z.number(),
  limit: z.number(),
  remaining: z.number(),
});

// ============================================================================
// ERROR EVENTS
// ============================================================================

export const WsErrorEventSchema = WsBaseEventSchema.extend({
  type: z.literal('error'),
  error: z.string(),
});

// ============================================================================
// SYSTEM EVENTS
// ============================================================================

export const WsSystemProgressEventSchema = WsBaseEventSchema.extend({
  type: z.literal('system.progress'),
  progress: z.number().optional(),
  step: z.string().optional(),
  loadId: z.string().optional(),
  total: z.number().optional(),
  current: z.number().optional(),
  phase: z.string().optional(),
  message: z.string().optional(),
});

// ============================================================================
// UNION TYPE
// ============================================================================

export const WsEventSchema = z.discriminatedUnion('type', [
  WsChatDeltaEventSchema,
  WsChatMessageEventSchema,
  WsChatToolCallEventSchema,
  WsChatToolResultEventSchema,
  WsSessionStatusEventSchema,
  WsProjectsUpdatedEventSchema,
  WsTokenBudgetEventSchema,
  WsErrorEventSchema,
  WsSystemProgressEventSchema,
]);

// ============================================================================
// TYPE EXPORTS
// ============================================================================

export type WsBaseEvent = z.infer<typeof WsBaseEventSchema>;
export type WsChatDeltaEvent = z.infer<typeof WsChatDeltaEventSchema>;
export type WsChatMessageEvent = z.infer<typeof WsChatMessageEventSchema>;
export type WsChatToolCallEvent = z.infer<typeof WsChatToolCallEventSchema>;
export type WsChatToolResultEvent = z.infer<typeof WsChatToolResultEventSchema>;
export type WsSessionStatusEvent = z.infer<typeof WsSessionStatusEventSchema>;
export type WsProjectsUpdatedEvent = z.infer<typeof WsProjectsUpdatedEventSchema>;
export type WsTokenBudgetEvent = z.infer<typeof WsTokenBudgetEventSchema>;
export type WsErrorEvent = z.infer<typeof WsErrorEventSchema>;
export type WsSystemProgressEvent = z.infer<typeof WsSystemProgressEventSchema>;
export type WsEvent = z.infer<typeof WsEventSchema>;
