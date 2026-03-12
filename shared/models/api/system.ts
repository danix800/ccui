import { z } from 'zod';

// ============================================================================
// SYSTEM / UTILITY ENDPOINT DTOs
// ============================================================================

export const AiMasterWorkspaceInfoSchema = z
  .object({
    workspacePath: z.string(),
    projectName: z.string(),
  })
  .strict();

export type AiMasterWorkspaceInfo = z.infer<typeof AiMasterWorkspaceInfoSchema>;

export const ActiveSessionItemSchema = z
  .object({
    key: z.string().optional(),
    projectPath: z.string().optional(),
    sessionId: z.string(),
    status: z.string().optional(),
    lastActivity: z.number().optional(),
    lastUserInput: z.string().nullable().optional(),
    source: z.string().optional(),
    exitCode: z.number().nullable().optional(),
  })
  .strict();

export type ActiveSessionItem = z.infer<typeof ActiveSessionItemSchema>;

export const ActiveSessionsResponseSchema = z
  .object({
    sessions: z.array(ActiveSessionItemSchema),
    statuses: z.record(z.string(), z.string()),
  })
  .strict();

export type ActiveSessionsResponse = z.infer<typeof ActiveSessionsResponseSchema>;
