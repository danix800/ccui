/**
 * Codex Provider
 *
 * Provider implementation for OpenAI Codex CLI sessions.
 * Codex stores sessions in JSONL files (~/.codex/sessions/).
 * This provider is read-only - sessions are created through Codex CLI.
 *
 * Note: This is a placeholder. Full implementation will be done in P2-5.
 *
 * @module providers/codex
 */

import BaseProvider from '../base-provider.js';

/**
 * Codex provider implementation
 */
class CodexProvider extends BaseProvider {
  constructor(config = {}) {
    super(config);
    this.name = 'codex';
  }

  /**
   * Gets the capabilities supported by Codex provider
   * @returns {Object} Provider capabilities
   */
  getCapabilities() {
    return {
      streaming: false,       // No streaming - read-only access to JSONL files
      permissions: false,     // No permission workflow
      mcpTools: false,        // Codex has its own tool system
      persistentQueries: false,
      configuration: false,   // No configuration through UI
      readOnly: true          // Sessions are read-only (created via Codex CLI)
    };
  }

  // Placeholder implementations - will be filled in P2-5
  // These currently delegate to existing codex-sessions.js module

  async createSession(projectPath, options = {}) {
    // Codex sessions are created through Codex CLI, not via API
    throw new Error('CodexProvider.createSession: Codex sessions must be created through Codex CLI');
  }

  async getSession(sessionId, options = {}) {
    // TODO: Delegate to projects/codex-sessions.js
    // Parse JSONL file to get session metadata
    throw new Error('CodexProvider.getSession: Not implemented yet (see P2-5)');
  }

  async listSessions(projectPath, options = {}) {
    // TODO: Delegate to projects/codex-sessions.js getCodexSessions
    throw new Error('CodexProvider.listSessions: Not implemented yet (see P2-5)');
  }

  async deleteSession(sessionId, options = {}) {
    // TODO: Delegate to projects/codex-sessions.js deleteCodexSession
    throw new Error('CodexProvider.deleteSession: Not implemented yet (see P2-5)');
  }

  async sendMessage(sessionId, message, options = {}) {
    // Codex sessions are read-only
    throw new Error('CodexProvider.sendMessage: Codex sessions are read-only');
  }

  async getMessages(sessionId, options = {}) {
    // TODO: Delegate to projects/codex-sessions.js getCodexSessionMessages
    throw new Error('CodexProvider.getMessages: Not implemented yet (see P2-5)');
  }

  async isAvailable() {
    // TODO: Check if ~/.codex directory exists
    // Could also check for codex CLI binary
    return true; // Optimistic default for now
  }

  async getStatus(sessionId) {
    // Codex sessions are static (completed JSONL files)
    return 'completed';
  }
}

export default CodexProvider;
