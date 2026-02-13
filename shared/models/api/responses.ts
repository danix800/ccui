import { z } from 'zod';

// ============================================================================
// STANDARD API RESPONSE
// ============================================================================

export const APIResponseSchema = z
  .object({
    success: z.boolean(),
    data: z.unknown().optional(),
    error: z.string().optional(),
    message: z.string().optional(),
  })
  .catchall(z.unknown());

export type APIResponse<T = any> = {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  [key: string]: any;
};

// ============================================================================
// PAGINATED API RESPONSE
// ============================================================================

export const PaginatedResponseSchema = z.object({
  success: z.boolean(),
  data: z.array(z.unknown()),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
  error: z.string().optional(),
});

export type PaginatedResponse<T> = {
  success: boolean;
  data: T[];
  total: number;
  limit: number;
  offset: number;
  error?: string;
};

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Create a successful API response
 */
export function createSuccessResponse<T>(data?: T, message?: string): APIResponse<T> {
  return {
    success: true,
    ...(data !== undefined && { data }),
    ...(message && { message }),
  };
}

/**
 * Create an error API response
 */
export function createErrorResponse(error: string, message?: string): APIResponse {
  return {
    success: false,
    error,
    ...(message && { message }),
  };
}

/**
 * Create a paginated response
 */
export function createPaginatedResponse<T>(
  data: T[],
  total: number,
  limit: number,
  offset: number
): PaginatedResponse<T> {
  return {
    success: true,
    data,
    total,
    limit,
    offset,
  };
}

/**
 * Validate API response structure
 */
export function parseAPIResponse(input: unknown): APIResponse {
  return APIResponseSchema.parse(input);
}

/**
 * Validate paginated response structure
 */
export function parsePaginatedResponse(input: unknown): PaginatedResponse<unknown> {
  return PaginatedResponseSchema.parse(input);
}
