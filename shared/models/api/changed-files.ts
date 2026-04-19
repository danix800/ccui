import { z } from 'zod';

export const ChangedFileEntrySchema = z.object({
  path: z.string(),
  relativePath: z.string(),
  status: z.enum(['added', 'modified']),
  firstSeenAt: z.string(),
  latestVersion: z.number(),
});

export type ChangedFileEntry = z.infer<typeof ChangedFileEntrySchema>;

export const ChangedFilesResponseSchema = z.object({
  files: z.array(ChangedFileEntrySchema),
  totalFiles: z.number(),
});

export type ChangedFilesResponse = z.infer<typeof ChangedFilesResponseSchema>;
