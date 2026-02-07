/**
 * Session Service
 *
 * Business logic layer for session management.
 * Orchestrates between providers, database, and manages session lifecycle.
 *
 * @module services/session-service
 */

import { getProvider, listProviders } from '../providers/index.js';
import { sessionMetadataDb } from '../database/sessions.js';
import {
  getSessions as getClaudeSessions,
  getSessionMessages as getClaudeSessionMessages,
  deleteSession as deleteClaudeSession,
  deleteAllSessions as deleteAllClaudeSessions
} from '../projects/claude-sessions.js';
import {
  getCursorSessions
} from '../projects/cursor-sessions.js';
import {
  getCodexSessions,
  getCodexSessionMessages,
  deleteCodexSession
} from '../projects/codex-sessions.js';

/**
 * Session Service class
 * Provides unified session management across all providers
 */
class SessionService {
  constructor() {
    this.activeSessions = new Map();
  }

  /**
   * Creates a new session for a project
   *
   * @param {string} projectPath - Path to the project directory
   * @param {string} providerName - Provider name ('claude', 'cursor', 'codex')
   * @param {Object} options - Session creation options
   * @param {string} [options.model] - AI model to use
   * @param {string} [options.initialMessage] - Initial message to send
   * @param {Object} [options.permissionPolicy] - Permission handling policy
   * @param {boolean} [options.enablePermissionHook] - Enable permission hook
   * @returns {Promise<Object>} Created session data
   * @throws {Error} If session creation fails
   */
  async createSession(projectPath, providerName = 'claude', options = {}) {
    const provider = getProvider(providerName);
    const capabilities = provider.getCapabilities();

    // Check if provider supports session creation
    if (capabilities.readOnly) {
      throw new Error(`Provider '${providerName}' is read-only and does not support session creation`);
    }

    // Create session via provider
    const session = await provider.createSession(projectPath, options);

    // Persist session metadata to database
    if (session && session.id) {
      try {
        sessionMetadataDb.saveSessionMetadata(session.id, projectPath, {
          permissionPolicy: options.permissionPolicy || { mode: 'manual' },
          model: options.model
        });
      } catch (err) {
        console.error('[SessionService] Failed to save session metadata:', err.message);
      }

      // Track active session
      this.activeSessions.set(session.id, {
        ...session,
        provider: providerName,
        projectPath
      });
    }

    return session;
  }

  /**
   * Gets a session by ID
   *
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Additional options
   * @param {string} [options.projectPath] - Project path (required for some providers)
   * @param {string} [options.provider] - Specific provider to check
   * @returns {Promise<Object|null>} Session data or null if not found
   */
  async getSession(sessionId, options = {}) {
    // Check active sessions first
    if (this.activeSessions.has(sessionId)) {
      return this.activeSessions.get(sessionId);
    }

    // If provider is specified, use it directly
    if (options.provider) {
      const provider = getProvider(options.provider);
      return await provider.getSession(sessionId, options);
    }

    // Try to get metadata from database
    const metadata = sessionMetadataDb.getSessionMetadata(sessionId);
    if (metadata) {
      return {
        id: sessionId,
        projectPath: metadata.project_path,
        permissionPolicy: metadata.permission_policy,
        model: metadata.model,
        createdAt: metadata.created_at,
        updatedAt: metadata.updated_at
      };
    }

    // Try each provider
    for (const providerName of listProviders()) {
      try {
        const provider = getProvider(providerName);
        const session = await provider.getSession(sessionId, options);
        if (session) {
          return { ...session, provider: providerName };
        }
      } catch (err) {
        // Continue to next provider
      }
    }

    return null;
  }

  /**
   * Lists sessions for a project
   *
   * @param {string} projectName - Encoded project name
   * @param {Object} options - Query options
   * @param {number} [options.limit=20] - Maximum number of sessions to return
   * @param {number} [options.offset=0] - Number of sessions to skip
   * @param {string} [options.provider] - Filter by provider ('claude', 'cursor', 'codex', 'all')
   * @returns {Promise<Object>} Sessions with pagination info
   */
  async listSessions(projectName, options = {}) {
    const { limit = 20, offset = 0, provider = 'all' } = options;

    // Get sessions from the appropriate source
    if (provider === 'all' || provider === 'claude') {
      const claudeResult = await getClaudeSessions(projectName, limit, offset);
      return claudeResult;
    }

    if (provider === 'cursor') {
      const cursorSessions = await getCursorSessions(projectName);
      const total = cursorSessions.length;
      const paginatedSessions = cursorSessions.slice(offset, offset + limit);
      return {
        sessions: paginatedSessions,
        hasMore: offset + limit < total,
        total,
        offset,
        limit
      };
    }

    if (provider === 'codex') {
      const codexSessions = await getCodexSessions(projectName);
      const total = codexSessions.length;
      const paginatedSessions = codexSessions.slice(offset, offset + limit);
      return {
        sessions: paginatedSessions,
        hasMore: offset + limit < total,
        total,
        offset,
        limit
      };
    }

    return { sessions: [], hasMore: false, total: 0 };
  }

  /**
   * Deletes a session
   *
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Additional options
   * @param {string} options.projectName - Project name (required)
   * @param {string} [options.provider='claude'] - Provider name
   * @returns {Promise<boolean>} True if deleted successfully
   * @throws {Error} If deletion fails
   */
  async deleteSession(sessionId, options = {}) {
    const { projectName, provider = 'claude' } = options;

    if (!projectName) {
      throw new Error('projectName is required for session deletion');
    }

    // Delete from provider's storage
    if (provider === 'claude') {
      await deleteClaudeSession(projectName, sessionId);
    } else if (provider === 'codex') {
      await deleteCodexSession(projectName, sessionId);
    } else {
      // Try using the provider interface
      const providerInstance = getProvider(provider);
      await providerInstance.deleteSession(sessionId, { projectPath: projectName });
    }

    // Clean up database metadata
    try {
      sessionMetadataDb.deleteSessionMetadata(sessionId);
    } catch (err) {
      console.error('[SessionService] Failed to delete session metadata:', err.message);
    }

    // Remove from active sessions
    this.activeSessions.delete(sessionId);

    return true;
  }

  /**
   * Deletes all sessions for a project
   *
   * @param {string} projectName - Project name
   * @param {string} [provider='claude'] - Provider name
   * @returns {Promise<boolean>} True if deleted successfully
   */
  async deleteAllSessions(projectName, provider = 'claude') {
    if (provider === 'claude') {
      await deleteAllClaudeSessions(projectName);
    }

    // Clean up active sessions for this project
    for (const [sessionId, session] of this.activeSessions.entries()) {
      if (session.projectPath === projectName || session.projectName === projectName) {
        this.activeSessions.delete(sessionId);
        try {
          sessionMetadataDb.deleteSessionMetadata(sessionId);
        } catch (err) {
          // Ignore errors
        }
      }
    }

    return true;
  }

  /**
   * Sends a message to a session
   *
   * @param {string} sessionId - Session identifier
   * @param {string} message - Message content to send
   * @param {Object} options - Message options
   * @param {string} [options.projectPath] - Project path
   * @param {Object} [options.permissionPolicy] - Permission handling for this message
   * @param {string} [options.provider='claude'] - Provider name
   * @returns {Promise<Object>} Response data
   * @throws {Error} If message sending fails
   */
  async sendMessage(sessionId, message, options = {}) {
    const { provider: providerName = 'claude', projectPath, permissionPolicy } = options;

    const provider = getProvider(providerName);
    const capabilities = provider.getCapabilities();

    // Check if provider supports message sending
    if (capabilities.readOnly) {
      throw new Error(`Provider '${providerName}' is read-only and does not support message sending`);
    }

    // Use stored permission policy if not provided
    let effectivePolicy = permissionPolicy;
    if (!effectivePolicy) {
      effectivePolicy = this.getSessionPermissionPolicy(sessionId);
    }

    return await provider.sendMessage(sessionId, message, {
      ...options,
      permissionPolicy: effectivePolicy
    });
  }

  /**
   * Aborts a running session
   *
   * @param {string} sessionId - Session identifier
   * @param {string} [providerName='claude'] - Provider name
   * @returns {Promise<boolean>} True if aborted successfully
   */
  async abortSession(sessionId, providerName = 'claude') {
    const provider = getProvider(providerName);
    return await provider.abortSession(sessionId);
  }

  /**
   * Resumes a session
   *
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Resume options
   * @param {string} [options.provider='claude'] - Provider name
   * @returns {Promise<Object>} Resumed session data
   */
  async resumeSession(sessionId, options = {}) {
    const { provider: providerName = 'claude' } = options;
    const provider = getProvider(providerName);
    return await provider.resumeSession(sessionId, options);
  }

  /**
   * Gets the permission policy for a session
   *
   * @param {string} sessionId - Session identifier
   * @returns {Object|null} Permission policy or null if not found
   */
  getSessionPermissionPolicy(sessionId) {
    // Check active sessions first
    const activeSession = this.activeSessions.get(sessionId);
    if (activeSession?.permissionPolicy) {
      return activeSession.permissionPolicy;
    }

    // Fall back to database
    return sessionMetadataDb.getPermissionPolicy(sessionId);
  }

  /**
   * Sets a summary for a session
   *
   * @param {string} sessionId - Session identifier
   * @param {string} summary - Session summary
   * @returns {boolean} True if set successfully
   */
  setSessionSummary(sessionId, summary) {
    const session = this.activeSessions.get(sessionId);
    if (session) {
      session.summary = summary;
      return true;
    }
    return false;
  }

  /**
   * Gets all active sessions
   *
   * @returns {Array} Array of active session info
   */
  getActiveSessions() {
    return Array.from(this.activeSessions.values());
  }

  /**
   * Checks if a session is active
   *
   * @param {string} sessionId - Session identifier
   * @returns {boolean} True if session is active
   */
  isSessionActive(sessionId) {
    return this.activeSessions.has(sessionId);
  }

  /**
   * Tracks an active session
   *
   * @param {string} sessionId - Session identifier
   * @param {Object} sessionData - Session data
   */
  trackSession(sessionId, sessionData) {
    this.activeSessions.set(sessionId, sessionData);
  }

  /**
   * Untracks an active session
   *
   * @param {string} sessionId - Session identifier
   */
  untrackSession(sessionId) {
    this.activeSessions.delete(sessionId);
  }
}

// Export singleton instance
const sessionService = new SessionService();
export default sessionService;

// Named exports for flexibility
export { SessionService };
