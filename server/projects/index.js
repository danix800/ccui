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
  saveProjectConfig
} from './config.js';

// Project discovery functions
export {
  detectTaskMasterFolder,
  generateDisplayName,
  extractProjectDirectory,
  getProjects
} from './discovery.js';

// Project management functions
export {
  addProjectManually,
  renameProject,
  isProjectEmpty,
  deleteProject
} from './management.js';

// Claude sessions functions
export {
  getSessions,
  parseJsonlSessions,
  getSessionMessages,
  deleteSession,
  deleteAllSessions
} from './claude-sessions.js';

// Cursor sessions functions
export {
  getCursorSessions
} from './cursor-sessions.js';

// Codex sessions functions
export {
  getCodexSessions,
  parseCodexSessionFile,
  getCodexSessionMessages,
  deleteCodexSession
} from './codex-sessions.js';