import { z } from 'zod';

// ============================================================================
// WS COMMANDS (client -> server)
// ============================================================================
//
// Goals:
// - Provide a single canonical contract for inbound WS commands.
// - Keep validation permissive enough for backward compatibility (passthrough),
//   while still enforcing critical field types for safety.

const ClaudeCommandOptionsSchema = z
  .object({
    projectPath: z.string().optional(),
    sessionId: z.string().optional(),
    appSessionId: z.string().optional(),
    clientMessageId: z.string().optional(),
  })
  .passthrough();

const CursorCommandOptionsSchema = z
  .object({
    cwd: z.string().optional(),
    sessionId: z.string().optional(),
    model: z.string().optional(),
    appSessionId: z.string().optional(),
    clientMessageId: z.string().optional(),
  })
  .passthrough();

const CodexCommandOptionsSchema = z
  .object({
    projectPath: z.string().optional(),
    cwd: z.string().optional(),
    sessionId: z.string().optional(),
    model: z.string().optional(),
    appSessionId: z.string().optional(),
    clientMessageId: z.string().optional(),
  })
  .passthrough();

const OpencodeCommandOptionsSchema = z
  .object({
    projectPath: z.string().optional(),
    cwd: z.string().optional(),
    sessionId: z.string().optional(),
    model: z.string().optional(),
    appSessionId: z.string().optional(),
    clientMessageId: z.string().optional(),
  })
  .passthrough();

export const WsClaudeCommandSchema = z
  .object({
    type: z.literal('claude-command'),
    command: z.string().optional(),
    options: ClaudeCommandOptionsSchema.optional(),
  })
  .passthrough();

export const WsCursorCommandSchema = z
  .object({
    type: z.literal('cursor-command'),
    command: z.string().optional(),
    options: CursorCommandOptionsSchema.optional(),
  })
  .passthrough();

export const WsCodexCommandSchema = z
  .object({
    type: z.literal('codex-command'),
    command: z.string().optional(),
    options: CodexCommandOptionsSchema.optional(),
  })
  .passthrough();

export const WsOpencodeCommandSchema = z
  .object({
    type: z.literal('opencode-command'),
    command: z.string().optional(),
    options: OpencodeCommandOptionsSchema.optional(),
  })
  .passthrough();

const DshCommandOptionsSchema = z
  .object({
    projectPath: z.string().optional(),
    cwd: z.string().optional(),
    sessionId: z.string().optional(),
    model: z.string().optional(),
    permissionMode: z.string().optional(),
    appSessionId: z.string().optional(),
    clientMessageId: z.string().optional(),
  })
  .passthrough();

export const WsDshCommandSchema = z
  .object({
    type: z.literal('dsh-command'),
    command: z.string().optional(),
    options: DshCommandOptionsSchema.optional(),
  })
  .passthrough();

export const WsCursorResumeSchema = z
  .object({
    type: z.literal('cursor-resume'),
    sessionId: z.string(),
    options: z
      .object({
        cwd: z.string().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export const WsAbortSessionSchema = z
  .object({
    type: z.literal('abort-session'),
    sessionId: z.string(),
    provider: z.string().optional(),
  })
  .passthrough();

export const WsClaudePermissionResponseSchema = z
  .object({
    type: z.literal('claude-permission-response'),
    requestId: z.string().optional(),
    sessionId: z.string().optional(),
    allow: z.boolean().optional(),
    updatedInput: z.unknown().optional(),
    message: z.string().optional(),
    rememberEntry: z.unknown().optional(),
  })
  .passthrough();

export const WsCursorAbortSchema = z
  .object({
    type: z.literal('cursor-abort'),
    sessionId: z.string(),
  })
  .passthrough();

export const WsCheckSessionStatusSchema = z
  .object({
    type: z.literal('check-session-status'),
    sessionId: z.string(),
    provider: z.string().optional(),
  })
  .passthrough();

export const WsGetActiveSessionsSchema = z
  .object({
    type: z.literal('get-active-sessions'),
  })
  .passthrough();

export const WsCommandSchema = z.discriminatedUnion('type', [
  WsClaudeCommandSchema,
  WsCursorCommandSchema,
  WsCodexCommandSchema,
  WsOpencodeCommandSchema,
  WsDshCommandSchema,
  WsCursorResumeSchema,
  WsAbortSessionSchema,
  WsClaudePermissionResponseSchema,
  WsCursorAbortSchema,
  WsCheckSessionStatusSchema,
  WsGetActiveSessionsSchema,
]);

export type WsCommand = z.infer<typeof WsCommandSchema>;

// ============================================================================
// RUNTIME VALIDATION
// ============================================================================

export function parseWsCommand(input: unknown): WsCommand {
  return WsCommandSchema.parse(input);
}

export function safeParseWsCommand(input: unknown) {
  return WsCommandSchema.safeParse(input);
}

export function isWsCommand(input: unknown): input is WsCommand {
  return WsCommandSchema.safeParse(input).success;
}
