import { z } from 'zod';

// ============================================================================
// PROVIDER SESSIONS (auxiliary endpoints)
// ============================================================================

export const CodexProviderSessionMetaDtoSchema = z
  .object({
    id: z.string(),
    summary: z.string(),
    messageCount: z.number(),
    lastActivity: z.string(),
    cwd: z.string().optional(),
    model: z.string().optional(),
    filePath: z.string().optional(),
    provider: z.literal('codex'),
  })
  .strict();

export type CodexProviderSessionMetaDto = z.infer<typeof CodexProviderSessionMetaDtoSchema>;

export const CodexSessionsListResponseSchema = z.union([
  z
    .object({
      success: z.literal(true),
      sessions: z.array(CodexProviderSessionMetaDtoSchema),
    })
    .strict(),
  z
    .object({
      success: z.literal(false),
      error: z.string(),
    })
    .strict(),
]);

export type CodexSessionsListResponse = z.infer<typeof CodexSessionsListResponseSchema>;

export const CursorProviderSessionMetaDtoSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    createdAt: z.string().nullable(),
    mode: z.string().nullable(),
    projectPath: z.string(),
    lastMessage: z.string().nullable(),
    messageCount: z.number(),
    agentId: z.string().optional(),
    latestRootBlobId: z.string().optional(),
  })
  .strict();

export type CursorProviderSessionMetaDto = z.infer<typeof CursorProviderSessionMetaDtoSchema>;

export const CursorSessionsListResponseSchema = z.union([
  z
    .object({
      success: z.literal(true).optional(),
      sessions: z.array(CursorProviderSessionMetaDtoSchema),
      cwdId: z.string(),
      path: z.string(),
    })
    .strict(),
  z
    .object({
      success: z.literal(false).optional(),
      error: z.string(),
      details: z.string().optional(),
    })
    .strict(),
]);

export type CursorSessionsListResponse = z.infer<typeof CursorSessionsListResponseSchema>;
