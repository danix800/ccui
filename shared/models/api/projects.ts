import { z } from 'zod';

import { ProjectListItemSchema } from '@shared/models/core/project';

// ============================================================================
// PROJECTS / WORKSPACE ENDPOINT DTOs
// ============================================================================

export const CreateWorkspaceResponseSchema = z
  .object({
    success: z.boolean(),
    project: ProjectListItemSchema,
    message: z.string().optional(),
  })
  .strict();

export type CreateWorkspaceResponse = z.infer<typeof CreateWorkspaceResponseSchema>;

export const CloneProgressEventSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('progress'),
      message: z.string().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('complete'),
      message: z.string().optional(),
      project: ProjectListItemSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('error'),
      message: z.string().optional(),
    })
    .strict(),
]);

export type CloneProgressEvent = z.infer<typeof CloneProgressEventSchema>;
