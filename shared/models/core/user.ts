import { z } from 'zod';

// ============================================================================
// USER
// ============================================================================

export const UserSchema = z.object({
  id: z.number(),
  username: z.string(),
  password_hash: z.string().optional(),
  created_at: z.string(),
  last_login: z.string().nullable().optional(),
  is_active: z.boolean(),
  git_name: z.string().nullable().optional(),
  git_email: z.string().nullable().optional(),
  has_completed_onboarding: z.boolean(),
});

export type User = z.infer<typeof UserSchema>;
