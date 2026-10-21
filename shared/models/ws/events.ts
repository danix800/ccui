import { z } from 'zod';

import { TaskMasterStatusSchema } from '@shared/models/core/common';
import { ProjectTaskMasterInfoSchema } from '@shared/models/core/project';
import { TaskMasterTaskSchema } from '@shared/models/core/task';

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
  parentToolUseId: z.string().optional(),
});

export const WsChatMessageEventSchema = WsBaseEventSchema.extend({
  type: z.literal('chat.message'),
  role: z.enum(['user', 'assistant', 'system']),
  content: z.string(),
  clientMessageId: z.string().optional(),
  parentToolUseId: z.string().optional(),
  /** SDKAssistantMessage.uuid – used by resumeSessionAt for rewind */
  messageUuid: z.string().optional(),
});

export const WsChatToolCallEventSchema = WsBaseEventSchema.extend({
  type: z.literal('chat.tool_call'),
  toolCallId: z.string(),
  toolName: z.string(),
  input: z.unknown(),
  parentToolUseId: z.string().optional(),
});

export const WsChatToolResultEventSchema = WsBaseEventSchema.extend({
  type: z.literal('chat.tool_result'),
  toolCallId: z.string(),
  output: z.unknown(),
  isError: z.boolean(),
  parentToolUseId: z.string().optional(),
});

// ============================================================================
// SESSION EVENTS
// ============================================================================

export const WsSessionStatusEventSchema = WsBaseEventSchema.extend({
  type: z.literal('session.status'),
  provider: z.enum(['claude', 'cursor', 'codex', 'opencode', 'dsh']),
  isProcessing: z.boolean(),
  responseMetrics: z
    .object({
      ttftMs: z.number(),
      totalLatencyMs: z.number(),
      tps: z.number().optional(),
    })
    .optional(),
});

export const WsSessionCreatedEventSchema = WsBaseEventSchema.extend({
  type: z.literal('session.created'),
  sessionId: z.string(),
  provider: z.enum(['claude', 'cursor', 'codex', 'opencode', 'dsh']).optional(),
  model: z.string().optional(),
  cwd: z.string().optional(),
  providerSessionId: z.string().optional(),
});

export const WsSessionCompactingEventSchema = WsBaseEventSchema.extend({
  type: z.literal('session.compacting'),
  isCompacting: z.boolean(),
});

// ============================================================================
// PROJECT EVENTS
// ============================================================================

export const WsProjectsUpdatedEventSchema = WsBaseEventSchema.extend({
  type: z.literal('projects.updated'),
  changedFile: z.string().optional(),
  // Use passthrough to accept whatever shape the backend discovery pipeline produces.
  // Strict validation of project items is handled by the API layer, not the WS layer.
  projects: z.array(z.record(z.string(), z.unknown())).optional(),
});

// ============================================================================
// TASKMASTER EVENTS
// ============================================================================

const TaskMasterProjectDataSchema = z.union([
  ProjectTaskMasterInfoSchema.passthrough(),
  z
    .object({
      hasTaskmaster: z.boolean().optional(),
      status: z.string().optional(),
    })
    .passthrough(),
]);

const TaskMasterTasksDataSchema = z.union([
  z.array(TaskMasterTaskSchema),
  z.record(z.string(), z.unknown()),
]);

export const WsTaskMasterProjectUpdatedEventSchema = WsBaseEventSchema.extend({
  type: z.literal('taskmaster-project-updated'),
  projectName: z.string(),
  taskMasterData: TaskMasterProjectDataSchema,
  timestamp: z.string(),
});

export const WsTaskMasterTasksUpdatedEventSchema = WsBaseEventSchema.extend({
  type: z.literal('taskmaster-tasks-updated'),
  projectName: z.string(),
  tasksData: TaskMasterTasksDataSchema.nullable(),
  timestamp: z.string(),
});

export const WsTaskMasterMcpStatusChangedEventSchema = WsBaseEventSchema.extend({
  type: z.literal('taskmaster-mcp-status-changed'),
  mcpStatus: TaskMasterStatusSchema.passthrough().nullable(),
  timestamp: z.string(),
});

export const WsTaskMasterUpdateEventSchema = WsBaseEventSchema.extend({
  type: z.literal('taskmaster-update'),
  updateType: z.string(),
  data: z.record(z.string(), z.unknown()),
  timestamp: z.string(),
});

// ============================================================================
// SESSIONS EVENTS
// ============================================================================

export const WsSessionsActiveEventSchema = WsBaseEventSchema.extend({
  type: z.literal('sessions.active'),
  sessions: z.array(
    z.object({
      provider: z.enum(['claude', 'cursor', 'codex', 'opencode', 'dsh']),
      sessionId: z.string(),
      status: z.string().optional(),
      startedAt: z.string().optional(),
      startTime: z.number().optional(),
      projectPath: z.string().nullable().optional(),
      lastUserInput: z.string().nullable().optional(),
    })
  ),
});

// ============================================================================
// TOKEN BUDGET EVENTS
// ============================================================================

export const WsTokenBudgetEventSchema = WsBaseEventSchema.extend({
  type: z.literal('token.budget'),
  used: z.number(),
  limit: z.number(),
  remaining: z.number(),
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
  cacheReadTokens: z.number().optional(),
  cacheCreationTokens: z.number().optional(),
  model: z.string().optional(),
  costUsd: z.number().optional(),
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
// SUGGESTION EVENTS
// ============================================================================

export const WsSuggestionResultEventSchema = WsBaseEventSchema.extend({
  type: z.literal('suggestion.result'),
  suggestion: z.string(),
});

// ============================================================================
// PERMISSION EVENTS
// ============================================================================

export const WsPermissionRequestEventSchema = WsBaseEventSchema.extend({
  type: z.literal('permission.request'),
  provider: z.enum(['claude', 'cursor', 'codex', 'opencode', 'dsh']).optional(),
  requestId: z.string(),
  toolName: z.string(),
  input: z.unknown(),
  fileBasedHook: z.boolean().optional(),
});

export const WsPermissionCancelledEventSchema = WsBaseEventSchema.extend({
  type: z.literal('permission.cancelled'),
  provider: z.enum(['claude', 'cursor', 'codex', 'opencode', 'dsh']).optional(),
  requestId: z.string(),
  reason: z.string().optional(),
});

export const WsPermissionAutoAllowedEventSchema = WsBaseEventSchema.extend({
  type: z.literal('permission.auto_allowed'),
  provider: z.enum(['claude', 'cursor', 'codex', 'opencode', 'dsh']).optional(),
  toolName: z.string(),
  reason: z.string().optional(),
});

export const WsPermissionAutoDeniedEventSchema = WsBaseEventSchema.extend({
  type: z.literal('permission.auto_denied'),
  provider: z.enum(['claude', 'cursor', 'codex', 'opencode', 'dsh']).optional(),
  toolName: z.string(),
  reason: z.string().optional(),
});

// ============================================================================
// RESPONSE METRICS EVENTS
// ============================================================================

export const WsResponseMetricsEventSchema = WsBaseEventSchema.extend({
  type: z.literal('response.metrics'),
  ttftMs: z.number(),
  tps: z.number(),
  totalLatencyMs: z.number(),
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
  WsSessionCreatedEventSchema,
  WsSessionCompactingEventSchema,
  WsProjectsUpdatedEventSchema,
  WsTaskMasterProjectUpdatedEventSchema,
  WsTaskMasterTasksUpdatedEventSchema,
  WsTaskMasterMcpStatusChangedEventSchema,
  WsTaskMasterUpdateEventSchema,
  WsSessionsActiveEventSchema,
  WsTokenBudgetEventSchema,
  WsResponseMetricsEventSchema,
  WsErrorEventSchema,
  WsSystemProgressEventSchema,
  WsSuggestionResultEventSchema,
  WsPermissionRequestEventSchema,
  WsPermissionCancelledEventSchema,
  WsPermissionAutoAllowedEventSchema,
  WsPermissionAutoDeniedEventSchema,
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
export type WsSessionCreatedEvent = z.infer<typeof WsSessionCreatedEventSchema>;
export type WsSessionCompactingEvent = z.infer<typeof WsSessionCompactingEventSchema>;
export type WsProjectsUpdatedEvent = z.infer<typeof WsProjectsUpdatedEventSchema>;
export type WsTaskMasterProjectUpdatedEvent = z.infer<typeof WsTaskMasterProjectUpdatedEventSchema>;
export type WsTaskMasterTasksUpdatedEvent = z.infer<typeof WsTaskMasterTasksUpdatedEventSchema>;
export type WsTaskMasterMcpStatusChangedEvent = z.infer<
  typeof WsTaskMasterMcpStatusChangedEventSchema
>;
export type WsTaskMasterUpdateEvent = z.infer<typeof WsTaskMasterUpdateEventSchema>;
export type WsSessionsActiveEvent = z.infer<typeof WsSessionsActiveEventSchema>;
export type WsTokenBudgetEvent = z.infer<typeof WsTokenBudgetEventSchema>;
export type WsResponseMetricsEvent = z.infer<typeof WsResponseMetricsEventSchema>;
export type WsErrorEvent = z.infer<typeof WsErrorEventSchema>;
export type WsSystemProgressEvent = z.infer<typeof WsSystemProgressEventSchema>;
export type WsSuggestionResultEvent = z.infer<typeof WsSuggestionResultEventSchema>;
export type WsPermissionRequestEvent = z.infer<typeof WsPermissionRequestEventSchema>;
export type WsPermissionCancelledEvent = z.infer<typeof WsPermissionCancelledEventSchema>;
export type WsPermissionAutoAllowedEvent = z.infer<typeof WsPermissionAutoAllowedEventSchema>;
export type WsPermissionAutoDeniedEvent = z.infer<typeof WsPermissionAutoDeniedEventSchema>;
export type WsEvent = z.infer<typeof WsEventSchema>;
