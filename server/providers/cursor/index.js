/**
 * Cursor Provider
 *
 * Provider implementation for Cursor IDE sessions.
 * Cursor stores sessions in SQLite databases (~/.cursor/chats/).
 * This provider is read-only - sessions are created through Cursor IDE.
 *
 * Note: This is a placeholder. Full implementation will be done in P2-4.
 *
 * @module providers/cursor
 */

import BaseProvider from '../base-provider.js';

/**
 * Cursor provider implementation
 */
class CursorProvider extends BaseProvider {
  constructor(config = {}) {
    super(config);
    this.name = 'cursor';
  }

  /**
   * Gets the capabilities supported by Cursor provider
   * @returns {Object} Provider capabilities
   */
  getCapabilities() {
    return {
      streaming: false,       // No streaming - read-only access
      permissions: false,     // No permission workflow
      mcpTools: false,        // MCP config managed separately
      persistentQueries: false,
      configuration: true,    // Has MCP and other configs
      readOnly: true          // Sessions are read-only (created via Cursor IDE)
    };
  }

  // Placeholder implementations - will be filled in P2-4
  // These currently delegate to existing cursor routes

  async createSession(projectPath, options = {}) {
    // Cursor sessions are created through Cursor IDE, not via API
    throw new Error('CursorProvider.createSession: Cursor sessions must be created through Cursor IDE');
  }

  async getSession(sessionId, options = {}) {
    // TODO: Delegate to routes/cursor/sessions.js getSession
    throw new Error('CursorProvider.getSession: Not implemented yet (see P2-4)');
  }

  async listSessions(projectPath, options = {}) {
    // TODO: Delegate to routes/cursor/sessions.js getSessions
    throw new Error('CursorProvider.listSessions: Not implemented yet (see P2-4)');
  }

  async deleteSession(sessionId, options = {}) {
    // TODO: Implement session deletion (remove SQLite DB)
    throw new Error('CursorProvider.deleteSession: Not implemented yet (see P2-4)');
  }

  async sendMessage(sessionId, message, options = {}) {
    // Cursor sessions are read-only
    throw new Error('CursorProvider.sendMessage: Cursor sessions are read-only');
  }

  async getMessages(sessionId, options = {}) {
    // TODO: Delegate to routes/cursor/sessions.js getSession
    // Parse blobs table from SQLite database
    throw new Error('CursorProvider.getMessages: Not implemented yet (see P2-4)');
  }

  async isAvailable() {
    // TODO: Check if ~/.cursor directory exists
    // Could also check for Cursor process or config
    return true; // Optimistic default for now
  }

  async getStatus(sessionId) {
    // Cursor sessions are static (not real-time)
    return 'completed';
  }

  // Cursor-specific methods for configuration
  // These will be added during P2-4 implementation

  /**
   * Gets Cursor configuration
   * @returns {Promise<Object>} Cursor config
   */
  async getCursorConfig() {
    // TODO: Delegate to routes/cursor/config.js getConfig
    throw new Error('CursorProvider.getCursorConfig: Not implemented yet (see P2-4)');
  }

  /**
   * Gets Cursor MCP configuration
   * @returns {Promise<Object>} MCP config
   */
  async getMcpConfig() {
    // TODO: Delegate to routes/cursor/config.js getMcpConfig
    throw new Error('CursorProvider.getMcpConfig: Not implemented yet (see P2-4)');
  }
}

export default CursorProvider;
