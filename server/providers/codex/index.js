/**
 * Codex Provider
 *
 * Provider implementation for OpenAI Codex CLI sessions.
 * Codex stores sessions in JSONL files (~/.codex/sessions/).
 * This provider is read-only - sessions are created through Codex CLI.
 *
 * @module providers/codex
 */

import BaseProvider from '../base-provider.js';
import {
  getCodexSessions,
  getCodexSessionMessages,
  deleteCodexSession,
  parseCodexSessionFile
} from '../../projects/codex-sessions.js';
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';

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

  /**
   * Creates a session - Not supported for Codex
   * @param {string} projectPath - Project path
   * @param {Object} options - Session options
   * @throws {Error} Always throws - sessions must be created via Codex CLI
   */
  async createSession(projectPath, options = {}) {
    // Codex sessions are created through Codex CLI, not via API
    throw new Error('Codex sessions must be created through Codex CLI, not through this interface');
  }

  /**
   * Gets a specific session by ID
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Additional options
   * @param {string} [options.projectPath] - Project path (optional for filtering)
   * @returns {Promise<Session|null>} Session data or null if not found
   */
  async getSession(sessionId, options = {}) {
    try {
      const codexSessionsDir = path.join(os.homedir(), '.codex', 'sessions');

      // Find session file by searching through all JSONL files
      const findSessionFile = async (dir) => {
        try {
          const entries = await fs.readdir(dir, { withFileTypes: true });
          for (const entry of entries) {
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory()) {
              const found = await findSessionFile(fullPath);
              if (found) return found;
            } else if (entry.name.includes(sessionId) && entry.name.endsWith('.jsonl')) {
              return fullPath;
            }
          }
        } catch (error) {
          // Skip directories we can't read
        }
        return null;
      };

      const sessionFilePath = await findSessionFile(codexSessionsDir);
      if (!sessionFilePath) {
        return null;
      }

      // Parse the session file to get metadata
      const sessionData = await parseCodexSessionFile(sessionFilePath);
      if (!sessionData || sessionData.id !== sessionId) {
        return null;
      }

      // Convert to provider format
      return {
        id: sessionData.id,
        projectPath: sessionData.cwd,
        status: 'completed', // All Codex sessions are completed JSONL files
        createdAt: new Date(sessionData.timestamp),
        lastActivity: new Date(sessionData.timestamp),
        summary: sessionData.summary || 'Codex Session',
        messageCount: sessionData.messageCount || 0,
        model: sessionData.model,
        metadata: {
          filePath: sessionFilePath,
          provider: 'codex',
          git: sessionData.git
        }
      };

    } catch (error) {
      console.error(`CodexProvider.getSession error for ${sessionId}:`, error);
      return null;
    }
  }

  /**
   * Lists all sessions for a project
   * @param {string} projectPath - Project directory path
   * @param {Object} options - Query options
   * @param {number} [options.limit=5] - Maximum number of sessions to return
   * @param {number} [options.offset=0] - Number of sessions to skip (for pagination)
   * @returns {Promise<Session[]>} Array of sessions
   */
  async listSessions(projectPath, options = {}) {
    try {
      const { limit = 5, offset = 0 } = options;

      // Use existing getCodexSessions function
      const codexSessions = await getCodexSessions(projectPath, { limit: limit + offset });

      // Apply offset by slicing the array
      const paginatedSessions = codexSessions.slice(offset, offset + limit);

      // Convert to provider format
      return paginatedSessions.map(session => ({
        id: session.id,
        projectPath: session.cwd,
        status: 'completed',
        createdAt: new Date(session.lastActivity),
        lastActivity: new Date(session.lastActivity),
        summary: session.summary,
        messageCount: session.messageCount,
        model: session.model,
        metadata: {
          filePath: session.filePath,
          provider: 'codex'
        }
      }));

    } catch (error) {
      console.error(`CodexProvider.listSessions error for ${projectPath}:`, error);
      return [];
    }
  }

  /**
   * Deletes a session
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Additional options
   * @returns {Promise<boolean>} True if deleted successfully
   * @throws {Error} If deletion fails
   */
  async deleteSession(sessionId, options = {}) {
    try {
      await deleteCodexSession(sessionId);
      return true;
    } catch (error) {
      console.error(`CodexProvider.deleteSession error for ${sessionId}:`, error);
      throw error;
    }
  }

  /**
   * Sends a message to a session - Not supported for Codex
   * @param {string} sessionId - Session identifier
   * @param {string} message - Message content
   * @param {Object} options - Message options
   * @throws {Error} Always throws - Codex sessions are read-only
   */
  async sendMessage(sessionId, message, options = {}) {
    throw new Error('Codex sessions are read-only - messages cannot be sent to completed sessions');
  }

  /**
   * Gets messages from a session
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Query options
   * @param {number} [options.limit] - Maximum number of messages to return
   * @param {number} [options.offset=0] - Number of messages to skip
   * @returns {Promise<{messages: Message[], total: number, hasMore: boolean}>} Messages with pagination info
   */
  async getMessages(sessionId, options = {}) {
    try {
      const { limit = null, offset = 0 } = options;

      // Use existing getCodexSessionMessages function
      const result = await getCodexSessionMessages(sessionId, limit, offset);

      // Return in provider format (getCodexSessionMessages already returns correct format)
      return {
        messages: result.messages || [],
        total: result.total || 0,
        hasMore: result.hasMore || false,
        tokenUsage: result.tokenUsage || null
      };

    } catch (error) {
      console.error(`CodexProvider.getMessages error for ${sessionId}:`, error);
      return { messages: [], total: 0, hasMore: false };
    }
  }

  /**
   * Checks if Codex provider is available
   * @returns {Promise<boolean>} True if ~/.codex directory exists
   */
  async isAvailable() {
    try {
      const codexDir = path.join(os.homedir(), '.codex');
      const codexSessionsDir = path.join(codexDir, 'sessions');

      // Check if both .codex and .codex/sessions directories exist
      await fs.access(codexDir);
      await fs.access(codexSessionsDir);

      return true;
    } catch (error) {
      // .codex directory or sessions subdirectory doesn't exist
      return false;
    }
  }

  /**
   * Gets the status of a session
   * @param {string} sessionId - Session identifier
   * @returns {Promise<string>} Always returns 'completed' (Codex sessions are static JSONL files)
   */
  async getStatus(sessionId) {
    // All Codex sessions are completed static files
    return 'completed';
  }

  /**
   * Aborts a session - Not supported for Codex
   * @param {string} sessionId - Session identifier
   * @throws {Error} Always throws - sessions cannot be aborted
   */
  async abortSession(sessionId) {
    throw new Error('Codex sessions cannot be aborted - they are static JSONL files');
  }

  /**
   * Resumes a session - Not supported for Codex
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Resume options
   * @throws {Error} Always throws - sessions cannot be resumed
   */
  async resumeSession(sessionId, options = {}) {
    throw new Error('Codex sessions cannot be resumed - they are static JSONL files');
  }
}

export default CodexProvider;
