import {
  WsEventSchema,
  type WsEvent,
  WsChatDeltaEventSchema,
  WsChatMessageEventSchema,
  WsChatToolCallEventSchema,
  WsChatToolResultEventSchema,
  WsSessionStatusEventSchema,
  WsProjectsUpdatedEventSchema,
  WsTokenBudgetEventSchema,
  WsErrorEventSchema,
} from '@shared/models/ws/events';

// ============================================================================
// RUNTIME VALIDATION
// ============================================================================

/**
 * Parse unknown input into a validated WsEvent
 * Used at WebSocket message boundaries to ensure type safety
 *
 * @param input - Unknown input from WebSocket
 * @returns Parsed and validated WsEvent
 * @throws ZodError if input doesn't match any WsEvent schema
 */
export function parseWsEvent(input: unknown): WsEvent {
  return WsEventSchema.parse(input);
}

/**
 * Safe version that returns success/error result instead of throwing
 */
export function safeParseWsEvent(input: unknown) {
  return WsEventSchema.safeParse(input);
}

// ============================================================================
// INDIVIDUAL EVENT VALIDATORS
// ============================================================================

export function parseChatDeltaEvent(input: unknown) {
  return WsChatDeltaEventSchema.parse(input);
}

export function parseChatMessageEvent(input: unknown) {
  return WsChatMessageEventSchema.parse(input);
}

export function parseChatToolCallEvent(input: unknown) {
  return WsChatToolCallEventSchema.parse(input);
}

export function parseChatToolResultEvent(input: unknown) {
  return WsChatToolResultEventSchema.parse(input);
}

export function parseSessionStatusEvent(input: unknown) {
  return WsSessionStatusEventSchema.parse(input);
}

export function parseProjectsUpdatedEvent(input: unknown) {
  return WsProjectsUpdatedEventSchema.parse(input);
}

export function parseTokenBudgetEvent(input: unknown) {
  return WsTokenBudgetEventSchema.parse(input);
}

export function parseErrorEvent(input: unknown) {
  return WsErrorEventSchema.parse(input);
}

// ============================================================================
// TYPE GUARDS
// ============================================================================

export function isWsEvent(input: unknown): input is WsEvent {
  return WsEventSchema.safeParse(input).success;
}

export function isChatDeltaEvent(event: WsEvent): event is WsEvent & { type: 'chat.delta' } {
  return event.type === 'chat.delta';
}

export function isChatMessageEvent(event: WsEvent): event is WsEvent & { type: 'chat.message' } {
  return event.type === 'chat.message';
}

export function isChatToolCallEvent(event: WsEvent): event is WsEvent & { type: 'chat.tool_call' } {
  return event.type === 'chat.tool_call';
}

export function isChatToolResultEvent(
  event: WsEvent
): event is WsEvent & { type: 'chat.tool_result' } {
  return event.type === 'chat.tool_result';
}

export function isSessionStatusEvent(
  event: WsEvent
): event is WsEvent & { type: 'session.status' } {
  return event.type === 'session.status';
}

export function isProjectsUpdatedEvent(
  event: WsEvent
): event is WsEvent & { type: 'projects.updated' } {
  return event.type === 'projects.updated';
}

export function isTokenBudgetEvent(event: WsEvent): event is WsEvent & { type: 'token.budget' } {
  return event.type === 'token.budget';
}

export function isErrorEvent(event: WsEvent): event is WsEvent & { type: 'error' } {
  return event.type === 'error';
}
