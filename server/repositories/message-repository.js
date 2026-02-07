import BaseRepository from './base-repository.js';
import { messageIndexDb } from '../database/sessions.js';

/**
 * Message Repository
 *
 * Provides data access abstraction for message-related operations.
 * Wraps the existing messageIndexDb functionality for message indexing and search.
 */
class MessageRepository extends BaseRepository {
  constructor() {
    super('message_index');
  }

  /**
   * Find a message by session and message ID
   * Note: The current messageIndexDb doesn't have a direct findById for individual messages.
   * This would require querying the session storage directly.
   * @param {string} messageId - The message ID
   * @returns {Promise<Object|null>} The message or null if not found
   */
  async findById(messageId) {
    // The current system doesn't support direct message lookup by ID alone
    // since messages are stored by session ID. This method would need session context.
    throw new Error('findById requires session context. Use findBySessionAndId instead.');
  }

  /**
   * Find messages with optional filtering
   * @param {Object} options - Query options
   * @param {string} [options.projectPath] - Filter by project path
   * @param {string} [options.sessionId] - Filter by session ID
   * @param {string} [options.role] - Filter by message role
   * @param {number} [options.limit] - Maximum number of results
   * @param {number} [options.offset] - Number of results to skip
   * @returns {Promise<Array>} Array of messages
   */
  async findAll(options = {}) {
    try {
      // This implementation would require extending messageIndexDb to support general queries
      // For now, we'll delegate to the search functionality
      const { projectPath, sessionId, role, limit = 50, offset = 0 } = options;

      // If no search criteria, return empty array (avoid returning all messages)
      if (!projectPath && !sessionId) {
        return [];
      }

      // Use search with wildcard to get all messages for the context
      const searchOptions = {
        projectPath,
        sessionId,
        role,
        limit,
        offset
      };

      // Since the current messageIndexDb only supports FTS search,
      // we'll use a wildcard search to get all messages
      const result = await this.search('*', searchOptions);
      return result.results || [];
    } catch (error) {
      throw new Error(`Failed to find messages: ${error.message}`);
    }
  }

  /**
   * Index a single message (equivalent to create)
   * @param {Object} data - Message data
   * @param {string} data.sessionId - The session ID
   * @param {string} data.projectPath - The project path
   * @param {Object} data.message - The message object
   * @returns {Promise<Object>} The indexed message info
   */
  async create(data) {
    try {
      const { sessionId, projectPath, message } = data;

      if (!sessionId || !projectPath || !message) {
        throw new Error('sessionId, projectPath, and message are required');
      }

      const success = messageIndexDb.indexMessage(sessionId, projectPath, message);

      if (!success) {
        throw new Error('Failed to index message');
      }

      return {
        sessionId,
        projectPath,
        messageId: message.id,
        indexed: true
      };
    } catch (error) {
      throw new Error(`Failed to create message: ${error.message}`);
    }
  }

  /**
   * Update message - Not supported by current implementation
   * @param {string} messageId - The message ID
   * @param {Object} data - Data to update
   * @returns {Promise<boolean>} False (not supported)
   */
  async update(messageId, data) {
    // Message updates are not supported in the current implementation
    // Messages are typically immutable once indexed
    return false;
  }

  /**
   * Delete message - Not directly supported, use deleteBySession
   * @param {string} messageId - The message ID
   * @returns {Promise<boolean>} False (not supported without session context)
   */
  async delete(messageId) {
    // Individual message deletion is not supported
    // Only session-level deletion is available
    throw new Error('Individual message deletion not supported. Use deleteBySession instead.');
  }

  /**
   * Count messages with optional filtering
   * @param {Object} options - Query options
   * @param {string} [options.projectPath] - Filter by project path
   * @param {string} [options.sessionId] - Filter by session ID
   * @returns {Promise<number>} Number of messages
   */
  async count(options = {}) {
    try {
      const { projectPath, sessionId } = options;

      if (!projectPath && !sessionId) {
        // Get total count
        const stats = messageIndexDb.getIndexStats();
        return stats.totalMessages;
      }

      // For specific filtering, we need to use search
      const result = await this.search('*', { ...options, limit: 0 });
      return result.total || 0;
    } catch (error) {
      throw new Error(`Failed to count messages: ${error.message}`);
    }
  }

  /**
   * Index multiple messages in a batch
   * @param {string} sessionId - The session ID
   * @param {string} projectPath - The project path
   * @param {Array} messages - Array of messages to index
   * @returns {Promise<number>} Number of messages indexed
   */
  async indexBatch(sessionId, projectPath, messages) {
    try {
      return messageIndexDb.indexMessages(sessionId, projectPath, messages);
    } catch (error) {
      throw new Error(`Failed to index batch: ${error.message}`);
    }
  }

  /**
   * Search messages with full-text search
   * @param {string} query - Search query
   * @param {Object} [options] - Search options
   * @param {string} [options.projectPath] - Filter by project path
   * @param {string} [options.sessionId] - Filter by session ID
   * @param {string} [options.role] - Filter by message role
   * @param {number} [options.limit] - Maximum number of results
   * @param {number} [options.offset] - Number of results to skip
   * @returns {Promise<Object>} Search results with pagination info
   */
  async search(query, options = {}) {
    try {
      return messageIndexDb.search(query, options);
    } catch (error) {
      throw new Error(`Failed to search messages: ${error.message}`);
    }
  }

  /**
   * Delete all messages for a session
   * @param {string} sessionId - The session ID
   * @returns {Promise<boolean>} True if deleted
   */
  async deleteBySession(sessionId) {
    try {
      return messageIndexDb.deleteSessionIndex(sessionId);
    } catch (error) {
      throw new Error(`Failed to delete session messages: ${error.message}`);
    }
  }

  /**
   * Get indexing statistics
   * @returns {Promise<Object>} Indexing stats
   */
  async getStats() {
    try {
      return messageIndexDb.getIndexStats();
    } catch (error) {
      throw new Error(`Failed to get message stats: ${error.message}`);
    }
  }

  /**
   * Update index status for a session
   * @param {string} projectPath - The project path
   * @param {string} sessionId - The session ID
   * @param {string} status - The status to set
   * @param {Object} [options] - Additional options
   * @returns {Promise<boolean>} True if updated
   */
  async updateIndexStatus(projectPath, sessionId, status, options = {}) {
    try {
      return messageIndexDb.updateIndexStatus(projectPath, sessionId, status, options);
    } catch (error) {
      throw new Error(`Failed to update index status: ${error.message}`);
    }
  }

  /**
   * Get index status for a session
   * @param {string} projectPath - The project path
   * @param {string} sessionId - The session ID
   * @returns {Promise<Object|null>} Index status or null
   */
  async getIndexStatus(projectPath, sessionId) {
    try {
      return messageIndexDb.getIndexStatus(projectPath, sessionId);
    } catch (error) {
      throw new Error(`Failed to get index status: ${error.message}`);
    }
  }
}

export default new MessageRepository();