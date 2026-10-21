import { z } from 'zod';

import { PermissionModeSchema } from '@shared/models/core/settings';

// ============================================================================
// ENUMS
// ============================================================================

export const SessionStatusSchema = z.enum([
  'pending',
  'active',
  'paused',
  'completed',
  'failed',
  'cancelled',
  // UI-specific status values
  'idle',
  'running',
  'waiting_input',
]);

export type SessionStatus = z.infer<typeof SessionStatusSchema>;

// ============================================================================
// PROVIDERS
// ============================================================================

export const SessionProviderSchema = z.enum(['claude', 'cursor', 'codex', 'opencode', 'dsh']);

export type SessionProvider = z.infer<typeof SessionProviderSchema>;

// ============================================================================
// PERMISSION POLICY
// ============================================================================

export const PermissionPolicySchema = z
  .object({
    mode: z.union([PermissionModeSchema, z.string()]),
  })
  .catchall(z.unknown());

export type PermissionPolicy = z.infer<typeof PermissionPolicySchema>;

// ============================================================================
// SESSION METADATA
// ============================================================================

export const SessionMetadataSchema = z.object({
  session_id: z.string(),
  project_path: z.string(),
  permission_policy: PermissionPolicySchema.nullable().optional(),
  model: z.string().nullable().optional(),
  created_at: z.string(),
  updated_at: z.string(),
});

export type SessionMetadata = z.infer<typeof SessionMetadataSchema>;

// ============================================================================
// SESSION (extends metadata)
// ============================================================================

export const SessionSchema = SessionMetadataSchema.extend({
  status: SessionStatusSchema.optional(),
  messageCount: z.number().optional(),
  // Add fields for backward compatibility
  id: z.string().optional(),
  name: z.string().optional(),
  projectPath: z.string().optional(),
  app_session_id: z.string().optional(),
  provider_session_id: z.string().optional(),
  provider: SessionProviderSchema.optional(),
});

export type Session = z.infer<typeof SessionSchema>;

// ============================================================================
// SESSION LIST ITEM (UI VIEW MODEL)
// ============================================================================

/**
 * Canonical UI shape for session list rows.
 *
 * Boundary rules:
 * - `id` is always the CCUI `appSessionId` (format: `app-*`).
 * - `session_id` is kept during the compatibility window and equals `id`.
 * - `provider_session_id` is the provider's real session ID (nullable for app-only sessions).
 */
export const SessionListItemSchema = z
  .object({
    id: z.string(),
    session_id: z.string(),
    provider_session_id: z.string().nullable().optional(),
    provider: SessionProviderSchema,
    summary: z.string(),
    title: z.string().nullable().optional(),
    lastActivity: z.string(), // ISO string
    messageCount: z.number(),
    projectPath: z.string(),
    projectName: z.string(),
    totalTokens: z.number().optional(),
    costUsd: z.number().optional(),
    hasPgeData: z.boolean().optional(),
    linkCount: z.number().optional(),
  })
  .strict();

export type SessionListItem = z.infer<typeof SessionListItemSchema>;
