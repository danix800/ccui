/**
 * Base Provider Interface
 *
 * All AI providers (Claude, Cursor, Codex) must implement these methods.
 * This provides a unified abstraction layer for managing AI sessions
 * regardless of the underlying provider.
 *
 * @module providers/base-provider
 */

/**
 * Provider capabilities that can be optionally supported
 * @typedef {Object} ProviderCapabilities
 * @property {boolean} streaming - Supports real-time message streaming
 * @property {boolean} permissions - Requires permission approval workflow
 * @property {boolean} mcpTools - Supports MCP (Model Context Protocol) tools
 * @property {boolean} persistentQueries - Supports persistent query sessions
 * @property {boolean} configuration - Has configurable settings
 * @property {boolean} readOnly - Sessions are read-only (no message sending)
 */

/**
 * Session status enumeration
 * @typedef {'idle'|'running'|'waiting_input'|'completed'|'failed'} SessionStatus
 */

/**
 * Session data structure
 * @typedef {Object} Session
 * @property {string} id - Unique session identifier
 * @property {string} projectPath - Project path associated with the session
 * @property {SessionStatus} status - Current session status
 * @property {Date} createdAt - Session creation timestamp
 * @property {Date} [lastActivity] - Last activity timestamp
 * @property {string} [summary] - Session summary or title
 * @property {number} [messageCount] - Number of messages in session
 * @property {string} [model] - AI model used
 * @property {Object} [metadata] - Provider-specific metadata
 */

/**
 * Message data structure
 * @typedef {Object} Message
 * @property {string} type - Message type ('user', 'assistant', 'tool_use', 'tool_result', 'thinking')
 * @property {Date} timestamp - Message timestamp
 * @property {Object} message - Message content
 * @property {string} [toolName] - Tool name for tool_use messages
 * @property {string} [toolInput] - Tool input for tool_use messages
 * @property {string} [toolCallId] - Tool call ID for tool messages
 * @property {string} [output] - Tool output for tool_result messages
 */

/**
 * Base Provider class that defines the interface all providers must implement.
 * Providers should extend this class and implement the abstract methods.
 */
class BaseProvider {
  /**
   * Creates a new provider instance
   * @param {Object} config - Provider configuration options
   */
  constructor(config = {}) {
    if (this.constructor === BaseProvider) {
      throw new Error('BaseProvider is abstract and cannot be instantiated directly');
    }
    this.name = 'base';
    this.config = config;
  }

  // ========================================
  // Session Lifecycle Methods
  // ========================================

  /**
   * Creates a new session for a project
   * @param {string} projectPath - Path to the project directory
   * @param {Object} options - Session creation options
   * @param {string} [options.model] - AI model to use
   * @param {string} [options.initialMessage] - Initial message to send
   * @param {Object} [options.permissionPolicy] - Permission handling policy
   * @returns {Promise<Session>} Created session data
   * @throws {Error} If session creation fails
   */
  async createSession(projectPath, options = {}) {
    throw new Error(`${this.name}: createSession not implemented`);
  }

  /**
   * Gets a session by ID
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Additional options
   * @param {string} [options.projectPath] - Project path (required for some providers)
   * @returns {Promise<Session|null>} Session data or null if not found
   */
  async getSession(sessionId, options = {}) {
    throw new Error(`${this.name}: getSession not implemented`);
  }

  /**
   * Lists all sessions for a project
   * @param {string} projectPath - Path to the project directory
   * @param {Object} options - Query options
   * @param {number} [options.limit] - Maximum number of sessions to return
   * @param {number} [options.offset] - Number of sessions to skip
   * @returns {Promise<Session[]>} Array of sessions
   */
  async listSessions(projectPath, options = {}) {
    throw new Error(`${this.name}: listSessions not implemented`);
  }

  /**
   * Deletes a session
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Additional options
   * @param {string} [options.projectPath] - Project path (required for some providers)
   * @returns {Promise<boolean>} True if deleted successfully
   * @throws {Error} If deletion fails
   */
  async deleteSession(sessionId, options = {}) {
    throw new Error(`${this.name}: deleteSession not implemented`);
  }

  // ========================================
  // Messaging Methods
  // ========================================

  /**
   * Sends a message to a session
   * @param {string} sessionId - Session identifier
   * @param {string} message - Message content to send
   * @param {Object} options - Message options
   * @param {Object} [options.images] - Image attachments
   * @param {Object} [options.permissionPolicy] - Permission handling for this message
   * @returns {Promise<Object>} Response data or stream
   * @throws {Error} If message sending fails or not supported
   */
  async sendMessage(sessionId, message, options = {}) {
    throw new Error(`${this.name}: sendMessage not implemented`);
  }

  /**
   * Gets messages from a session
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Query options
   * @param {number} [options.limit] - Maximum number of messages to return
   * @param {number} [options.offset] - Number of messages to skip
   * @param {string} [options.projectPath] - Project path (required for some providers)
   * @returns {Promise<{messages: Message[], total: number, hasMore: boolean}>} Messages with pagination info
   */
  async getMessages(sessionId, options = {}) {
    throw new Error(`${this.name}: getMessages not implemented`);
  }

  // ========================================
  // Status Methods
  // ========================================

  /**
   * Checks if the provider is available and properly configured
   * @returns {Promise<boolean>} True if provider is available
   */
  async isAvailable() {
    throw new Error(`${this.name}: isAvailable not implemented`);
  }

  /**
   * Gets the status of a specific session
   * @param {string} sessionId - Session identifier
   * @returns {Promise<SessionStatus>} Current session status
   */
  async getStatus(sessionId) {
    throw new Error(`${this.name}: getStatus not implemented`);
  }

  // ========================================
  // Provider Information Methods
  // ========================================

  /**
   * Gets the capabilities supported by this provider
   * @returns {ProviderCapabilities} Object describing supported features
   */
  getCapabilities() {
    return {
      streaming: false,
      permissions: false,
      mcpTools: false,
      persistentQueries: false,
      configuration: false,
      readOnly: false
    };
  }

  /**
   * Gets the provider name
   * @returns {string} Provider name
   */
  getName() {
    return this.name;
  }

  /**
   * Gets provider-specific configuration
   * @returns {Object} Provider configuration
   */
  getConfig() {
    return { ...this.config };
  }

  // ========================================
  // Optional Session Control Methods
  // ========================================

  /**
   * Aborts a running session
   * @param {string} sessionId - Session identifier
   * @returns {Promise<boolean>} True if aborted successfully
   * @throws {Error} If abort fails or not supported
   */
  async abortSession(sessionId) {
    throw new Error(`${this.name}: abortSession not supported`);
  }

  /**
   * Resumes a paused or completed session
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Resume options
   * @returns {Promise<Session>} Resumed session data
   * @throws {Error} If resume fails or not supported
   */
  async resumeSession(sessionId, options = {}) {
    throw new Error(`${this.name}: resumeSession not supported`);
  }
}

export default BaseProvider;
