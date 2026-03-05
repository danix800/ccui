// ============================================================================
// SHARED MODELS - UNIFIED EXPORTS
// ============================================================================

// UI ViewModels / API boundaries (authoritative shapes)
export { SessionListItemSchema } from './core/session.js';
export type { SessionListItem } from './core/session.js';

export { ProjectListItemSchema } from './core/project.js';
export type {
  ProjectListItem,
  ProjectViewModel,
  ProjectSessionMeta,
  ProjectTaskMasterInfo,
  ProjectTaskMasterMetadata,
} from './core/project.js';

export { ProjectSessionMetaSchema, ProjectTaskMasterInfoSchema } from './core/project.js';
export { ProjectTaskMasterMetadataSchema } from './core/project.js';

// Legacy domain models (ProjectSchema/SessionSchema/etc) are intentionally not re-exported here.
// Import them from their source modules if needed.
export * from './core/message.js';
export * from './core/task.js';
export * from './core/user.js';
export * from './core/common.js';
export * from './core/chat.js';
export * from './core/settings.js';

// WebSocket Contract
export * from './ws/events.js';
export * from './ws/commands.js';
export * from './ws/validators.js';

// API Types
export * from './api/responses.js';
export * from './api/projects.js';
export * from './api/messages.js';
export * from './api/session.js';
export * from './api/system.js';
export * from './api/provider-sessions.js';

// Re-export Zod for consumers who need schema access
export { z } from 'zod';
