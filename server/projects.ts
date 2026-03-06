/**
 * PROJECT DISCOVERY AND MANAGEMENT SYSTEM
 * ========================================
 *
 * This file now serves as a thin re-export hub for all project-related functionality.
 * The actual implementation has been split into focused modules in the ./projects/ directory.
 *
 * For implementation details, see:
 * - ./projects/config.ts - Configuration management
 * - ./projects/discovery.ts - Project discovery and TaskMaster detection
 * - ./projects/management.ts - Project lifecycle management
 * - ./projects/claude-sessions.ts - Claude Code session handling
 * - ./projects/cursor-sessions.ts - Cursor editor session handling
 * - ./projects/codex-sessions.ts - Codex CLI session handling
 *
 * This structure maintains backward compatibility while improving code organization.
 */

// Re-export all functions from the modular implementation
export {
  // Configuration functions
  clearProjectDirectoryCache,
  clearProjectsCaches,
  loadProjectConfig,
  saveProjectConfig,

  // Project discovery functions
  detectTaskMasterFolder,
  generateDisplayName,
  extractProjectDirectory,
  getProjects,

  // Project management functions
  addProjectManually,
  renameProject,
  isProjectEmpty,
  deleteProject,

  // Claude sessions functions
  getSessions,
  parseJsonlSessions,
  getSessionMessages,
  deleteSession,
  deleteAllSessions,

  // Cursor sessions functions
  getCursorSessions,

  // Codex sessions functions
  getCodexSessions,
  parseCodexSessionFile,
  getCodexSessionMessages,
  deleteCodexSession,
} from '@server/projects/index';
