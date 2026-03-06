/**
 * Commands router - refactored into modular components
 *
 * This file now serves as a re-export hub for the modularized commands functionality.
 * The actual implementation has been split into focused modules:
 * - file-commands.js: File-related operations and directory scanning
 * - claude-commands.js: Built-in Claude command handlers
 * - system-commands.js: Command execution and processing
 */

// Re-export the modular router and utilities
export {
  default,
  scanCommandsDirectory,
  builtInCommands,
  builtInHandlers,
} from '@server/routes/commands/index';
