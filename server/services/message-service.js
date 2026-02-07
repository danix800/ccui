/**
 * Message Service
 *
 * Business logic layer for message management.
 * Handles message retrieval, search, and indexing operations.
 *
 * @module services/message-service
 */

import { getProvider } from '../providers/index.js';
import { messageIndexDb } from '../database/sessions.js';
import {
  getSessionMessages as getClaudeMessages
} from '../projects/claude-sessions.js';
import {
  getCodexSessionMessages
} from '../projects/codex-sessions.js';

/**
 * Message Service class
 * Provides unified message management across all providers
 */
class MessageService {
  constructor() {
    // Message cache for frequently accessed messages
    this.messageCache = new Map();
    this.cacheTimeout = 10000; // 10 seconds cache TTL
  }

  /**
   * Gets messages for a session
   *
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Query options
   * @param {string} options.projectName - Project name (required)
   * @param {number} [options.limit=null] - Maximum number of messages to return
   * @param {number} [options.offset=0] - Number of messages to skip
   * @param {string} [options.provider='claude'] - Provider name
   * @returns {Promise<Object>} Messages with pagination info
   */
  async getMessages(sessionId, options = {}) {
    const { projectName, limit = null, offset = 0, provider = 'claude' } = options;

    if (!projectName) {
      throw new Error('projectName is required for message retrieval');
    }

    // Generate cache key
    const cacheKey = `${projectName}:${sessionId}:${limit}:${offset}`;

    // Check cache
    if (this.messageCache.has(cacheKey)) {
      const cached = this.messageCache.get(cacheKey);
      if (Date.now() - cached.timestamp < this.cacheTimeout) {
        return cached.data;
      }
    }

    let result;

    if (provider === 'claude') {
      result = await getClaudeMessages(projectName, sessionId, limit, offset);
    } else if (provider === 'codex') {
      result = await getCodexSessionMessages(projectName, sessionId, limit, offset);
    } else {
      // Try using the provider interface
      const providerInstance = getProvider(provider);
      result = await providerInstance.getMessages(sessionId, {
        projectPath: projectName,
        limit,
        offset
      });
    }

    // Normalize result format
    const normalizedResult = this.normalizeMessageResult(result, limit);

    // Update cache
    this.messageCache.set(cacheKey, {
      data: normalizedResult,
      timestamp: Date.now()
    });

    return normalizedResult;
  }

  /**
   * Normalizes message result to a consistent format
   *
   * @param {Object|Array} result - Raw result from provider
   * @param {number|null} limit - Requested limit
   * @returns {Object} Normalized result with messages, total, hasMore
   */
  normalizeMessageResult(result, limit) {
    // Handle array result (backward compatibility)
    if (Array.isArray(result)) {
      return {
        messages: result,
        total: result.length,
        hasMore: false
      };
    }

    // Already in correct format
    return {
      messages: result.messages || [],
      total: result.total || 0,
      hasMore: result.hasMore || false,
      offset: result.offset,
      limit: result.limit
    };
  }

  /**
   * Gets the most recent messages for a session
   *
   * @param {string} sessionId - Session identifier
   * @param {Object} options - Query options
   * @param {string} options.projectName - Project name
   * @param {number} [options.count=10] - Number of recent messages
   * @returns {Promise<Array>} Recent messages
   */
  async getRecentMessages(sessionId, options = {}) {
    const { projectName, count = 10, provider = 'claude' } = options;

    const result = await this.getMessages(sessionId, {
      projectName,
      limit: count,
      offset: 0,
      provider
    });

    return result.messages;
  }

  /**
   * Searches messages across sessions
   *
   * @param {string} query - Search query
   * @param {Object} options - Search options
   * @param {string} [options.projectPath] - Filter by project path
   * @param {string} [options.sessionId] - Filter by session ID
   * @param {string} [options.role] - Filter by message role ('user', 'assistant')
   * @param {number} [options.limit=50] - Maximum results
   * @param {number} [options.offset=0] - Skip results
   * @returns {Promise<Object>} Search results with pagination
   */
  async searchMessages(query, options = {}) {
    const {
      projectPath = null,
      sessionId = null,
      role = null,
      limit = 50,
      offset = 0
    } = options;

    return messageIndexDb.search(query, {
      projectPath,
      sessionId,
      role,
      limit,
      offset
    });
  }

  /**
   * Indexes messages for a session
   *
   * @param {string} sessionId - Session identifier
   * @param {string} projectPath - Project path
   * @param {Array} messages - Messages to index
   * @returns {number} Number of messages indexed
   */
  indexMessages(sessionId, projectPath, messages) {
    return messageIndexDb.indexMessages(sessionId, projectPath, messages);
  }

  /**
   * Indexes a single message
   *
   * @param {string} sessionId - Session identifier
   * @param {string} projectPath - Project path
   * @param {Object} message - Message to index
   * @returns {boolean} True if indexed successfully
   */
  indexMessage(sessionId, projectPath, message) {
    return messageIndexDb.indexMessage(sessionId, projectPath, message);
  }

  /**
   * Gets message indexing statistics
   *
   * @returns {Object} Index statistics
   */
  getIndexStats() {
    return messageIndexDb.getIndexStats();
  }

  /**
   * Gets index status for a session
   *
   * @param {string} projectPath - Project path
   * @param {string} sessionId - Session identifier
   * @returns {Object|null} Index status or null if not indexed
   */
  getIndexStatus(projectPath, sessionId) {
    return messageIndexDb.getIndexStatus(projectPath, sessionId);
  }

  /**
   * Updates index status for a session
   *
   * @param {string} projectPath - Project path
   * @param {string} sessionId - Session identifier
   * @param {string} status - Status ('pending', 'indexing', 'completed', 'error')
   * @param {Object} options - Additional status options
   * @returns {boolean} True if updated successfully
   */
  updateIndexStatus(projectPath, sessionId, status, options = {}) {
    return messageIndexDb.updateIndexStatus(projectPath, sessionId, status, options);
  }

  /**
   * Deletes message index for a session
   *
   * @param {string} sessionId - Session identifier
   * @returns {boolean} True if deleted successfully
   */
  deleteSessionIndex(sessionId) {
    return messageIndexDb.deleteSessionIndex(sessionId);
  }

  /**
   * Extracts text content from a message
   *
   * @param {Object} message - Message object
   * @returns {string} Extracted text content
   */
  extractTextContent(message) {
    if (!message || !message.content) {
      return '';
    }

    if (typeof message.content === 'string') {
      return message.content;
    }

    if (Array.isArray(message.content)) {
      return message.content
        .filter(item => item.type === 'text')
        .map(item => item.text)
        .join('\n');
    }

    return '';
  }

  /**
   * Formats messages for display
   *
   * @param {Array} messages - Raw messages
   * @returns {Array} Formatted messages
   */
  formatMessagesForDisplay(messages) {
    return messages.map(msg => {
      const formatted = {
        id: msg.uuid || msg.id,
        sessionId: msg.sessionId,
        type: msg.type,
        role: msg.message?.role,
        timestamp: msg.timestamp,
        content: this.extractTextContent(msg.message)
      };

      // Add tool information if present
      if (msg.type === 'tool_use' || msg.toolName) {
        formatted.toolName = msg.toolName;
        formatted.toolInput = msg.toolInput;
      }

      if (msg.type === 'tool_result' || msg.output) {
        formatted.toolCallId = msg.toolCallId;
        formatted.output = msg.output;
      }

      return formatted;
    });
  }

  /**
   * Clears the message cache
   */
  clearCache() {
    this.messageCache.clear();
  }

  /**
   * Clears cache for a specific session
   *
   * @param {string} sessionId - Session identifier
   */
  clearSessionCache(sessionId) {
    for (const key of this.messageCache.keys()) {
      if (key.includes(`:${sessionId}:`)) {
        this.messageCache.delete(key);
      }
    }
  }
}

// Export singleton instance
const messageService = new MessageService();
export default messageService;

// Named exports for flexibility
export { MessageService };
