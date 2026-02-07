/**
 * Claude Provider
 *
 * Provider implementation for Claude Code CLI via the Agent SDK.
 * This provider supports real-time streaming, permissions, and MCP tools.
 *
 * This is a wrapper around the existing claude-sdk modules to provide a
 * unified interface. It does NOT duplicate logic - it delegates to the
 * existing implementations.
 *
 * @module providers/claude
 */

import BaseProvider from '../base-provider.js';

// Import from existing claude-sdk modules
import {
  queryClaudeSDK,
  abortClaudeSDKSession,
  getSession as getActiveSession,
  getAllSessions,
  getActiveClaudeSDKSessions,
  isClaudeSDKSessionActive,
  setSessionSummary,
  scheduleSessionRemoval,
  removeSession,
  getSessionPermissionPolicy
} from '../../claude-sdk/index.js';

/**
 * Claude provider implementation
 * Wraps existing claude-sdk functionality with a unified provider interface
 */
class ClaudeProvider extends BaseProvider {
  /**
   * Creates a new ClaudeProvider instance
   * @param {Object} config - Provider configuration
   * @param {Object} [config.database] - Database instance for persistent storage
   * @param {Object} [config.wsServer] - WebSocket server for real-time communication
   */
  constructor(config = {}) {
    super(config);
    this.name = 'claude';
    this.database = config.database || null;
    this.wsServer = config.wsServer || null;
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

  /**
   * Creates a new session for a project
   * @param {string} projectPath - Path to the project directory
   * @param {Object} options - Session creation options
   * @param {string} [options.model] - AI model to use
   * @param {string} [options.initialMessage] - Initial message to send
   * @param {Object} [options.permissionPolicy] - Permission handling policy
   * @param {Object} [options.wsWriter] - WebSocket writer for real-time updates
   * @returns {Promise<Object>} Created session data with requestId
   */
  async createSession(projectPath, options = {}) {
    const {
      model,
      initialMessage,
      permissionPolicy = { mode: 'manual' },
      sessionId,
      wsWriter
    } = options;

    if (!projectPath) {
      throw new Error('projectPath is required');
    }
    if (!initialMessage) {
      throw new Error('initialMessage is required to create a Claude session');
    }

    // Generate a request ID for tracking asynchronous session creation
    const requestId = `req-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

    // Track captured session ID
    let capturedSessionId = sessionId || null;

    // Create a writer that captures session events
    const writer = wsWriter || {
      send: (data) => {
        // Capture session ID from session-created event
        if (data.type === 'session-created' && data.sessionId) {
          capturedSessionId = data.sessionId;
        }
      },
      setSessionId: (id) => {
        capturedSessionId = id;
      },
      getSessionId: () => capturedSessionId
    };

    // Build options for the SDK
    const sdkOptions = {
      cwd: projectPath,
      projectPath: projectPath,
      sessionId: sessionId,
      resume: !!sessionId,
      model: model,
      permissionPolicy: permissionPolicy,
      toolsSettings: {
        allowedTools: [],
        disallowedTools: [],
        skipPermissions: false
      }
    };

    // Start the query (returns a Promise that completes when the session finishes)
    // We don't await it here as sessions run asynchronously
    const queryPromise = queryClaudeSDK(initialMessage, sdkOptions, writer);

    // Return immediately with tracking info
    return {
      requestId,
      sessionId: capturedSessionId,
      projectPath,
      status: 'starting',
      queryPromise // Caller can await this if needed
    };
  }

  /**
   * Gets a session by ID
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Additional options
   * @returns {Promise<Object|null>} Session data or null if not found
   */
  async getSession(sessionId, options = {}) {
    // Get from active sessions (in-memory)
    const activeSession = getActiveSession(sessionId);

    if (activeSession) {
      return {
        id: sessionId,
        projectPath: activeSession.projectPath,
        status: activeSession.status,
        createdAt: new Date(activeSession.startTime),
        lastActivity: activeSession.startTime ? new Date(activeSession.startTime) : null,
        summary: activeSession.summary || null,
        metadata: {
          lastUserInput: activeSession.lastUserInput,
          permissionPolicy: activeSession.permissionPolicy
        }
      };
    }

    // If database is configured, try to get persisted session
    if (this.database && this.database.getSessionMetadata) {
      try {
        const metadata = this.database.getSessionMetadata(sessionId);
        if (metadata) {
          return {
            id: sessionId,
            projectPath: metadata.projectPath,
            status: 'idle', // Persisted sessions are not actively running
            createdAt: metadata.createdAt ? new Date(metadata.createdAt) : null,
            metadata: metadata
          };
        }
      } catch (err) {
        console.error(`[ClaudeProvider] Error getting session from database: ${err.message}`);
      }
    }

    return null;
  }

  /**
   * Lists all sessions for a project
   * @param {string} projectPath - Path to the project directory
   * @param {Object} options - Query options
   * @returns {Promise<Object[]>} Array of sessions
   */
  async listSessions(projectPath, options = {}) {
    const sessions = [];

    // Get active in-memory sessions
    const activeSessions = getActiveClaudeSDKSessions();
    for (const session of activeSessions) {
      // Filter by project path if specified
      if (!projectPath || session.projectPath === projectPath) {
        sessions.push({
          id: session.sessionId,
          projectPath: session.projectPath,
          status: session.status,
          createdAt: session.startTime ? new Date(session.startTime) : null,
          lastActivity: session.startTime ? new Date(session.startTime) : null,
          metadata: {
            lastUserInput: session.lastUserInput,
            source: 'active'
          }
        });
      }
    }

    return sessions;
  }

  /**
   * Deletes a session
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Additional options
   * @returns {Promise<boolean>} True if deleted successfully
   */
  async deleteSession(sessionId, options = {}) {
    // First try to abort if running
    const session = getActiveSession(sessionId);
    if (session && (session.status === 'running' || session.status === 'waiting_input')) {
      await this.abortSession(sessionId);
    }

    // Remove from active sessions
    removeSession(sessionId);

    return true;
  }

  /**
   * Sends a message to a session (resume session with new message)
   * @param {string} sessionId - Session identifier
   * @param {string} message - Message content to send
   * @param {Object} options - Message options
   * @returns {Promise<Object>} Response data
   */
  async sendMessage(sessionId, message, options = {}) {
    const {
      projectPath,
      permissionPolicy,
      wsWriter,
      images
    } = options;

    if (!projectPath) {
      throw new Error('projectPath is required');
    }
    if (!message) {
      throw new Error('message is required');
    }

    // Get existing permission policy if not provided
    let policy = permissionPolicy;
    if (!policy) {
      policy = getSessionPermissionPolicy(sessionId);
    }

    // Create a writer for updates
    const writer = wsWriter || {
      send: () => {},
      setSessionId: () => {},
      getSessionId: () => sessionId
    };

    // Build options for resuming the session
    const sdkOptions = {
      cwd: projectPath,
      projectPath: projectPath,
      sessionId: sessionId,
      resume: true,
      permissionPolicy: policy,
      images: images
    };

    // Start the query (runs asynchronously)
    const queryPromise = queryClaudeSDK(message, sdkOptions, writer);

    return {
      sessionId,
      status: 'message_sent',
      queryPromise
    };
  }

  /**
   * Gets messages from a session
   * Note: Claude SDK sessions are streamed - this method returns limited info
   * For full message history, use the database directly
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Query options
   * @returns {Promise<Object>} Messages with pagination info
   */
  async getMessages(sessionId, options = {}) {
    // Claude SDK sessions stream messages in real-time via WebSocket
    // Historical messages would need to be retrieved from the database
    // This is a limitation of the current architecture

    const session = getActiveSession(sessionId);
    if (!session) {
      return {
        messages: [],
        total: 0,
        hasMore: false
      };
    }

    // Return minimal info about the current session state
    const messages = [];
    if (session.lastUserInput) {
      messages.push({
        type: 'user',
        timestamp: new Date(session.startTime),
        message: { content: session.lastUserInput }
      });
    }

    return {
      messages,
      total: messages.length,
      hasMore: false
    };
  }

  /**
   * Checks if the provider is available
   * @returns {Promise<boolean>} True if provider is available
   */
  async isAvailable() {
    // Claude provider is always available if the SDK is installed
    // More sophisticated checks could verify API key availability
    try {
      // Try to import the SDK to verify it's available
      await import('@anthropic-ai/claude-agent-sdk');
      return true;
    } catch (err) {
      console.error('[ClaudeProvider] SDK not available:', err.message);
      return false;
    }
  }

  /**
   * Gets the status of a specific session
   * @param {string} sessionId - Session identifier
   * @returns {Promise<string>} Current session status
   */
  async getStatus(sessionId) {
    const session = getActiveSession(sessionId);
    if (!session) {
      return 'idle';
    }
    return session.status || 'idle';
  }

  /**
   * Aborts a running session
   * @param {string} sessionId - Session identifier
   * @returns {Promise<boolean>} True if aborted successfully
   */
  async abortSession(sessionId) {
    return abortClaudeSDKSession(sessionId);
  }

  /**
   * Resumes a session with a new message
   * This is an alias for sendMessage for semantic clarity
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Resume options
   * @returns {Promise<Object>} Resumed session data
   */
  async resumeSession(sessionId, options = {}) {
    if (!options.message) {
      throw new Error('message is required to resume a Claude session');
    }
    return this.sendMessage(sessionId, options.message, options);
  }

  /**
   * Sets a summary for a session
   * @param {string} sessionId - Session identifier
   * @param {string} summary - Session summary
   * @returns {boolean} True if summary was set
   */
  setSessionSummary(sessionId, summary) {
    return setSessionSummary(sessionId, summary);
  }

  /**
   * Gets all active session IDs
   * @returns {string[]} Array of active session IDs
   */
  getActiveSessionIds() {
    return getAllSessions();
  }

  /**
   * Checks if a session is currently active
   * @param {string} sessionId - Session identifier
   * @returns {boolean} True if session is active
   */
  isSessionActive(sessionId) {
    return isClaudeSDKSessionActive(sessionId);
  }
}

export default ClaudeProvider;
