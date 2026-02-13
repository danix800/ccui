import { z } from 'zod';

import { PermissionModeSchema } from './settings.js';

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
});

export type Session = z.infer<typeof SessionSchema>;
