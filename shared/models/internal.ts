// ============================================================================
// SHARED MODELS - INTERNAL (SERVER-ONLY) EXPORTS
// ============================================================================
//
// This module is intended for server/db/internal usage only.
// UI code should continue importing strict ViewModels from `shared/models`.

export { ProjectSchema } from './core/project.js';
export type { Project } from './core/project.js';

export { SessionSchema, SessionProviderSchema } from './core/session.js';
export type { Session, SessionProvider } from './core/session.js';
