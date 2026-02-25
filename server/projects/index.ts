/**
 * PROJECTS MODULE INDEX
 * =====================
 *
 * Re-exports all project-related functions from their respective modules
 * This maintains backward compatibility while organizing code into focused modules
 */

// Configuration functions
export { clearProjectDirectoryCache, loadProjectConfig, saveProjectConfig } from './config.js';

export type { ProjectConfig } from './config.js';

// Project discovery functions
export {
  detectTaskMasterFolder,
  generateDisplayName,
  extractProjectDirectory,
  getProjects,
} from './discovery.js';

export type {
  TaskMasterDetectionResult,
  TaskMetadata,
  DiscoveredProject,
  ProgressInfo,
  ProgressCallback,
  TaskMasterInfo,
} from './discovery.js';

// Project management functions
export { addProjectManually, renameProject, isProjectEmpty, deleteProject } from './management.js';

export type { AddProjectResult } from './management.js';

// Claude sessions functions
export {
  getSessions,
  parseJsonlSessions,
  getSessionMessages,
  deleteSession,
  deleteAllSessions,
} from './claude-sessions.js';

export type {
  ClaudeProviderSessionMeta,
  ClaudeProviderSessionsResult,
  ClaudeProviderSessionEntry,
  ClaudeProviderSessionMessagesResult,
  ClaudeParseJsonlSessionsResult,
} from './claude-sessions.js';

// Cursor sessions functions
export { getCursorSessions } from './cursor-sessions.js';

export type { CursorProviderSessionMeta } from './cursor-sessions.js';

// Codex sessions functions
export {
  getCodexSessions,
  parseCodexSessionFile,
  getCodexSessionMessages,
  deleteCodexSession,
} from './codex-sessions.js';

export type {
  CodexProviderSessionMeta,
  CodexSessionMeta,
  CodexMessage,
  CodexMessagesResult,
  CodexTokenUsage,
  CodexSessionOptions,
} from './codex-sessions.js';
