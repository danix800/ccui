/**
 * PROJECTS MODULE INDEX
 * =====================
 *
 * Re-exports all project-related functions from their respective modules
 * This maintains backward compatibility while organizing code into focused modules
 */

// Configuration functions
export {
  clearProjectDirectoryCache,
  loadProjectConfig,
  saveProjectConfig,
  updateProjectConfig,
} from '@server/projects/config';

export type { ProjectConfig } from '@server/projects/config';

// Project discovery functions
export {
  detectTaskMasterFolder,
  generateDisplayName,
  extractProjectDirectory,
  getProjects,
  clearDisplayNameCache,
} from '@server/projects/discovery';

export type {
  TaskMasterDetectionResult,
  TaskMetadata,
  DiscoveredProject,
  ProgressInfo,
  ProgressCallback,
  TaskMasterInfo,
} from '@server/projects/discovery';

// Project management functions
export {
  addProjectManually,
  renameProject,
  isProjectEmpty,
  deleteProject,
} from '@server/projects/management';

export type { AddProjectResult } from '@server/projects/management';

// Claude sessions functions
export {
  getSessions,
  parseJsonlSessions,
  getSessionMessages,
  getSessionOutline,
  deleteSession,
  deleteAllSessions,
  clearSessionSummaryCache,
} from '@server/projects/claude-sessions';

export type {
  ClaudeProviderSessionMeta,
  ClaudeProviderSessionsResult,
  ClaudeProviderSessionEntry,
  ClaudeProviderSessionMessagesResult,
  ClaudeParseJsonlSessionsResult,
} from '@server/projects/claude-sessions';

// Changed files
export { getSessionChangedFiles } from '@server/projects/changed-files';

// Cursor sessions functions
export { getCursorSessions } from '@server/projects/cursor-sessions';

export type { CursorProviderSessionMeta } from '@server/projects/cursor-sessions';

// Codex sessions functions
export {
  getCodexSessions,
  parseCodexSessionFile,
  getCodexSessionMessages,
  deleteCodexSession,
} from '@server/projects/codex-sessions';

export {
  getOpencodeSessions,
  getOpencodeSessionMessages,
  deleteOpencodeSession,
} from '@server/projects/opencode-sessions';

export {
  getDshSessions,
  getDshSessionMessages,
  deleteDshSession,
  invalidateDshSessionCache,
} from '@server/projects/dsh-sessions';

export type {
  CodexProviderSessionMeta,
  CodexSessionMeta,
  CodexMessage,
  CodexMessagesResult,
  CodexTokenUsage,
  CodexSessionOptions,
} from '@server/projects/codex-sessions';

export type {
  OpencodeProviderSessionMeta,
  OpencodeMessage,
  OpencodeMessagesResult,
} from '@server/projects/opencode-sessions';

export type {
  DshProviderSessionMeta,
  DshMessage,
  DshMessagesResult,
} from '@server/projects/dsh-sessions';

import { clearSessionSummaryCache } from '@server/projects/claude-sessions';
import { clearProjectDirectoryCache } from '@server/projects/config';
import { clearDisplayNameCache } from '@server/projects/discovery';

function clearProjectsCaches(): void {
  clearProjectDirectoryCache();
  clearDisplayNameCache();
  clearSessionSummaryCache();
}

export { clearProjectsCaches };
