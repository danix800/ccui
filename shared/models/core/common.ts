import { z } from 'zod';

// ============================================================================
// HELPER TYPES
// ============================================================================

export type UnknownRecord = { [K in string]: unknown };

export const FilterOptionsSchema = z.record(z.string(), z.unknown());
export type FilterOptions = z.infer<typeof FilterOptionsSchema>;

export const PaginationOptionsSchema = z.object({
  limit: z.number().optional(),
  offset: z.number().optional(),
});
export type PaginationOptions = z.infer<typeof PaginationOptionsSchema>;

export const QueryOptionsSchema = FilterOptionsSchema.and(PaginationOptionsSchema);
export type QueryOptions = z.infer<typeof QueryOptionsSchema>;

// ============================================================================
// OPERATION RESULT
// ============================================================================

export const OperationResultSchema = z.object({
  success: z.boolean(),
  data: z.unknown().optional(),
  error: z.union([z.string(), z.instanceof(Error)]).optional(),
  changes: z.number().optional(),
});

export type OperationResult<T = any> = {
  success: boolean;
  data?: T;
  error?: string | Error;
  changes?: number;
};

// ============================================================================
// ASYNC STATE (for React components)
// ============================================================================

export type AsyncState<T> = {
  data: T | null;
  loading: boolean;
  error: Error | null;
};

// ============================================================================
// TASK MASTER STATUS
// ============================================================================

export const TaskMasterStatusSchema = z.object({
  installation: z.object({
    isInstalled: z.boolean(),
    reason: z.string().optional(),
  }),
  mcpServer: z.object({
    hasMCPServer: z.boolean(),
    reason: z.string().optional(),
  }),
  isReady: z.boolean(),
});

export type TaskMasterStatus = z.infer<typeof TaskMasterStatusSchema>;
