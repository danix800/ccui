/**
 * Cursor CLI Integration Routes
 *
 * This module has been refactored into focused components:
 * - config.js: Configuration and MCP server management
 * - sessions.js: Session listing and detail endpoints
 * - utils.js: Utility functions for common operations
 * - index.js: Express router setup and re-exports
 *
 * This file serves as a backward-compatible re-export hub.
 */

// Re-export the modular router
export { default } from '@server/routes/cursor/index';
