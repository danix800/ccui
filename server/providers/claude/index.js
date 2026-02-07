/**
 * Claude Provider
 *
 * Provider implementation for Claude Code CLI via the Agent SDK.
 * This provider supports real-time streaming, permissions, and MCP tools.
 *
 * Note: This is a placeholder. Full implementation will be done in P2-3.
 *
 * @module providers/claude
 */

import BaseProvider from '../base-provider.js';

/**
 * Claude provider implementation
 */
class ClaudeProvider extends BaseProvider {
  constructor(config = {}) {
    super(config);
    this.name = 'claude';
  }

  /**
   * Gets the capabilities supported by Claude provider
   * @returns {Object} Provider capabilities
   */
  getCapabilities() {
    return {
      streaming: true,        // Supports real-time message streaming
      permissions: true,      // Requires permission approval workflow
      mcpTools: true,         // Supports MCP tools
      persistentQueries: true,// Supports persistent query sessions
      configuration: false,   // No separate config (uses claude.ai account)
      readOnly: false         // Can send messages
    };
  }

  // Placeholder implementations - will be filled in P2-3
  // These currently delegate to existing claude-sdk module

  async createSession(projectPath, options = {}) {
    // TODO: Delegate to claude-sdk/core.js queryClaudeSDK
    throw new Error('ClaudeProvider.createSession: Not implemented yet (see P2-3)');
  }

  async getSession(sessionId, options = {}) {
    // TODO: Delegate to claude-sdk/session-management.js getSession
    throw new Error('ClaudeProvider.getSession: Not implemented yet (see P2-3)');
  }

  async listSessions(projectPath, options = {}) {
    // TODO: Delegate to claude-sdk/session-management.js getAllSessions
    // Combined with database queries for persisted sessions
    throw new Error('ClaudeProvider.listSessions: Not implemented yet (see P2-3)');
  }

  async deleteSession(sessionId, options = {}) {
    // TODO: Delegate to session cleanup logic
    throw new Error('ClaudeProvider.deleteSession: Not implemented yet (see P2-3)');
  }

  async sendMessage(sessionId, message, options = {}) {
    // TODO: Delegate to stream-handler.js or message-loop.js
    throw new Error('ClaudeProvider.sendMessage: Not implemented yet (see P2-3)');
  }

  async getMessages(sessionId, options = {}) {
    // TODO: Get messages from database for this session
    throw new Error('ClaudeProvider.getMessages: Not implemented yet (see P2-3)');
  }

  async isAvailable() {
    // TODO: Check if claude CLI is available
    // Could verify by checking for claude binary or SDK availability
    return true; // Optimistic default for now
  }

  async getStatus(sessionId) {
    // TODO: Delegate to claude-sdk/session-management.js
    throw new Error('ClaudeProvider.getStatus: Not implemented yet (see P2-3)');
  }

  async abortSession(sessionId) {
    // TODO: Delegate to claude-sdk/core.js abortClaudeSDKSession
    throw new Error('ClaudeProvider.abortSession: Not implemented yet (see P2-3)');
  }
}

export default ClaudeProvider;
