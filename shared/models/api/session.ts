import { z } from 'zod';

import { SessionListItemSchema, SessionProviderSchema } from '@shared/models/core/session';

// ============================================================================
// SESSION DTOs (server/service boundaries)
// ============================================================================

export const SessionDetailDtoSchema = z
  .object({
    id: z.string(),
    provider: SessionProviderSchema.optional(),
    projectPath: z.string().optional(),
    projectName: z.string().optional(),
    permissionPolicy: z.unknown().optional(),
    model: z.string().optional(),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
    summary: z.string().optional(),
  })
  .strict();

export type SessionDetailDto = z.infer<typeof SessionDetailDtoSchema>;

export const SessionListResultDtoSchema = z
  .object({
    sessions: z.array(SessionListItemSchema),
    hasMore: z.boolean(),
    total: z.number(),
    offset: z.number().optional(),
    limit: z.number().optional(),
  })
  .strict();

export type SessionListResultDto = z.infer<typeof SessionListResultDtoSchema>;
