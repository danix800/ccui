// ============================================================================
// SHARED MODELS - INTERNAL (SERVER-ONLY) EXPORTS
// ============================================================================
//
// This module is intended for server/db/internal usage only.
// UI code should continue importing strict ViewModels from `shared/models`.

export { ProjectSchema } from '@shared/models/core/project';
export type { Project } from '@shared/models/core/project';

export { SessionSchema, SessionProviderSchema } from '@shared/models/core/session';
export type { Session, SessionProvider } from '@shared/models/core/session';
