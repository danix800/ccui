import { z } from 'zod';

export const ChangedFileEntrySchema = z.object({
  path: z.string(),
  relativePath: z.string(),
  status: z.enum(['added', 'modified']),
  firstSeenAt: z.string(),
  latestVersion: z.number(),
});

export type ChangedFileEntry = z.infer<typeof ChangedFileEntrySchema>;

export const TurnFileEntrySchema = z.object({
  path: z.string(),
  relativePath: z.string(),
  status: z.enum(['added', 'modified']),
  version: z.number(),
});

export type TurnFileEntry = z.infer<typeof TurnFileEntrySchema>;

export const TurnEntrySchema = z.object({
  messageId: z.string(),
  timestamp: z.string(),
  files: z.array(TurnFileEntrySchema),
});

export type TurnEntry = z.infer<typeof TurnEntrySchema>;

export const ChangedFilesResponseSchema = z.object({
  files: z.array(ChangedFileEntrySchema),
  totalFiles: z.number(),
  turns: z.array(TurnEntrySchema),
});

export type ChangedFilesResponse = z.infer<typeof ChangedFilesResponseSchema>;
