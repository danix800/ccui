import BaseRepository from './base-repository.js';
import { masterMessagesDb } from '../database/master-messages.js';

/**
 * Master Messages Repository
 *
 * Provides data access abstraction for cross-session coordination messages.
 * Wraps the existing masterMessagesDb functionality.
 */
class MasterMessagesRepository extends BaseRepository {
  constructor() {
    super('master_messages');
  }

  /**
   * Find a master message by ID
   * @param {number} messageId - The message ID
   * @returns {Promise<Object|null>} The message or null if not found
   */
  async findById(messageId) {
    try {
      return masterMessagesDb.getMessage(messageId);
    } catch (error) {
      throw new Error(`Failed to find master message ${messageId}: ${error.message}`);
    }
  }

  /**
   * Find all master messages with optional filtering
   * @param {Object} options - Query options
   * @param {number} [options.limit] - Maximum number of results (default: 50)
   * @param {string} [options.priority] - Filter by priority
   * @param {string} [options.type] - Filter by message type
   * @param {string} [options.status] - Filter by status (default: shows all, use 'pending' for pending only)
   * @param {number} [options.offset] - Number of results to skip
   * @returns {Promise<Array>} Array of master messages
   */
  async findAll(options = {}) {
    try {
      const { limit = 50, priority, type, status, offset } = options;

      let messages;

      if (status === 'pending' || (!status && !limit && !priority && !type)) {
        // Use the optimized pending messages query
        messages = masterMessagesDb.getPendingMessages({ limit, priority, type });
      } else {
        // For other filters, use recent messages and filter
        messages = masterMessagesDb.getRecentMessages(limit * 2); // Get more to account for filtering

        // Apply status filter if specified
        if (status) {
          messages = messages.filter(msg => msg.status === status);
        }

        // Apply priority filter if specified
        if (priority) {
          messages = messages.filter(msg => msg.priority === priority);
        }

        // Apply type filter if specified
        if (type) {
          messages = messages.filter(msg => msg.type === type);
        }

        // Apply pagination
        if (offset) {
          messages = messages.slice(offset);
        }
        if (limit) {
          messages = messages.slice(0, limit);
        }
      }

      return messages;
    } catch (error) {
      throw new Error(`Failed to find master messages: ${error.message}`);
    }
  }

  /**
   * Create a new master message
   * @param {Object} data - Message data
   * @param {string} data.fromSessionId - Source session ID
   * @param {string} data.fromProjectPath - Source project path
   * @param {string} data.type - Message type
   * @param {string} data.summary - Message summary
   * @param {Object} [data.options] - Additional options (priority, details, suggestedTarget)
   * @returns {Promise<Object>} The created message
   */
  async create(data) {
    try {
      const { fromSessionId, fromProjectPath, type, summary, options = {} } = data;

      if (!fromSessionId || !fromProjectPath || !type || !summary) {
        throw new Error('fromSessionId, fromProjectPath, type, and summary are required');
      }

      const result = masterMessagesDb.createMessage(
        fromSessionId,
        fromProjectPath,
        type,
        summary,
        options
      );

      return result;
    } catch (error) {
      throw new Error(`Failed to create master message: ${error.message}`);
    }
  }

  /**
   * Update message status - not directly supported, use specific status methods
   * @param {number} messageId - The message ID
   * @param {Object} data - Data to update
   * @returns {Promise<boolean>} False (not supported)
   */
  async update(messageId, data) {
    // Master messages don't support general updates
    // Use specific methods like markProcessing, markHandled, etc.
    throw new Error('General updates not supported. Use markProcessing, markHandled, or dismiss methods.');
  }

  /**
   * Delete master message - not supported
   * @param {number} messageId - The message ID
   * @returns {Promise<boolean>} False (not supported)
   */
  async delete(messageId) {
    // Master messages are typically not deleted, only marked as handled/dismissed
    throw new Error('Master message deletion not supported. Use dismiss method instead.');
  }

  /**
   * Count master messages with optional filtering
   * @param {Object} options - Query options
   * @param {string} [options.status] - Filter by status
   * @param {string} [options.priority] - Filter by priority
   * @param {string} [options.type] - Filter by message type
   * @returns {Promise<number>} Number of messages
   */
  async count(options = {}) {
    try {
      const { status = 'pending', priority, type } = options;

      // Get messages and count them (since the DB doesn't have a direct count method)
      const messages = await this.findAll({ ...options, limit: 1000 }); // High limit for counting
      return messages.length;
    } catch (error) {
      throw new Error(`Failed to count master messages: ${error.message}`);
    }
  }

  /**
   * Find pending messages (optimized query)
   * @param {Object} [options] - Query options
   * @param {number} [options.limit] - Maximum number of results
   * @param {string} [options.priority] - Filter by priority
   * @param {string} [options.type] - Filter by message type
   * @returns {Promise<Array>} Array of pending messages
   */
  async findPending(options = {}) {
    try {
      return masterMessagesDb.getPendingMessages(options);
    } catch (error) {
      throw new Error(`Failed to find pending messages: ${error.message}`);
    }
  }

  /**
   * Mark a message as being processed
   * @param {number} messageId - The message ID
   * @param {string} handledBy - Session ID of the handler
   * @returns {Promise<boolean>} True if marked as processing
   */
  async markProcessing(messageId, handledBy) {
    try {
      return masterMessagesDb.markProcessing(messageId, handledBy);
    } catch (error) {
      throw new Error(`Failed to mark message ${messageId} as processing: ${error.message}`);
    }
  }

  /**
   * Mark a message as handled
   * @param {number} messageId - The message ID
   * @param {string} handledBy - Session ID of the handler
   * @param {string} [response] - Response message
   * @returns {Promise<boolean>} True if marked as handled
   */
  async markHandled(messageId, handledBy, response = null) {
    try {
      return masterMessagesDb.markHandled(messageId, handledBy, response);
    } catch (error) {
      throw new Error(`Failed to mark message ${messageId} as handled: ${error.message}`);
    }
  }

  /**
   * Dismiss a message (won't be handled)
   * @param {number} messageId - The message ID
   * @param {string} handledBy - Session ID of the dismisser
   * @param {string} [response] - Dismissal reason
   * @returns {Promise<boolean>} True if dismissed
   */
  async dismiss(messageId, handledBy, response = null) {
    try {
      return masterMessagesDb.dismissMessage(messageId, handledBy, response);
    } catch (error) {
      throw new Error(`Failed to dismiss message ${messageId}: ${error.message}`);
    }
  }

  /**
   * Get message statistics
   * @returns {Promise<Object>} Statistics object
   */
  async getStats() {
    try {
      return masterMessagesDb.getStats();
    } catch (error) {
      throw new Error(`Failed to get master message stats: ${error.message}`);
    }
  }

  /**
   * Get recent messages (for history/audit)
   * @param {number} [limit] - Maximum number of messages (default: 100)
   * @returns {Promise<Array>} Array of recent messages
   */
  async getRecent(limit = 100) {
    try {
      return masterMessagesDb.getRecentMessages(limit);
    } catch (error) {
      throw new Error(`Failed to get recent messages: ${error.message}`);
    }
  }
}

export default new MasterMessagesRepository();