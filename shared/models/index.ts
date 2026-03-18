// ============================================================================
// SHARED MODELS - UNIFIED EXPORTS
// ============================================================================

// UI ViewModels / API boundaries (authoritative shapes)
export { SessionListItemSchema } from '@shared/models/core/session';
export type { SessionListItem } from '@shared/models/core/session';

export { ProjectListItemSchema } from '@shared/models/core/project';
export type {
  ProjectListItem,
  ProjectViewModel,
  ProjectSessionMeta,
  ProjectTaskMasterInfo,
  ProjectTaskMasterMetadata,
  GitStatus,
  GitInfo,
} from '@shared/models/core/project';

export {
  ProjectSessionMetaSchema,
  ProjectTaskMasterInfoSchema,
  GitStatusSchema,
  GitInfoSchema,
} from '@shared/models/core/project';
export { ProjectTaskMasterMetadataSchema } from '@shared/models/core/project';

// Legacy domain models (ProjectSchema/SessionSchema/etc) are intentionally not re-exported here.
// Import them from their source modules if needed.
export * from '@shared/models/core/message';
export * from '@shared/models/core/task';
export * from '@shared/models/core/user';
export * from '@shared/models/core/common';
export * from '@shared/models/core/chat';
export * from '@shared/models/core/settings';

// WebSocket Contract
export * from '@shared/models/ws/events';
export * from '@shared/models/ws/commands';
export * from '@shared/models/ws/validators';

// API Types
export * from '@shared/models/api/responses';
export * from '@shared/models/api/projects';
export * from '@shared/models/api/messages';
export * from '@shared/models/api/session';
export * from '@shared/models/api/system';
export * from '@shared/models/api/provider-sessions';

// Re-export Zod for consumers who need schema access
export { z } from 'zod';
