/**
 * Claude SDK Integration - Modular Re-export Hub
 *
 * This module provides SDK-based integration with Claude using the @anthropic-ai/claude-agent-sdk.
 * It has been refactored into focused modules for better maintainability while preserving
 * backward compatibility through re-exports.
 *
 * Key features:
 * - Direct SDK integration without child processes
 * - Session management with abort capability
 * - Options mapping between CLI and SDK formats
 * - WebSocket message streaming
 * - Modular architecture for easier maintenance
 */

// Re-export all functions from the modular components
export * from '@server/claude-sdk/index';
