import BaseRepository from './base-repository.js';
import { sessionMetadataDb, messageIndexDb } from '../database/sessions.js';

/**
 * Session Repository
 *
 * Provides data access abstraction for session-related operations.
 * Wraps the existing sessionMetadataDb and messageIndexDb functionality.
 */
class SessionRepository extends BaseRepository {
  constructor() {
    super('session_metadata');
  }

  /**
   * Find a session by ID
   * @param {string} sessionId - The session ID
   * @returns {Promise<Object|null>} The session metadata or null if not found
   */
  async findById(sessionId) {
    try {
      return sessionMetadataDb.getSessionMetadata(sessionId);
    } catch (error) {
      throw new Error(`Failed to find session ${sessionId}: ${error.message}`);
    }
  }

  /**
   * Find all sessions for a project
   * @param {Object} options - Query options
   * @param {string} options.projectPath - The project path to filter by
   * @param {number} [options.limit] - Maximum number of results
   * @param {number} [options.offset] - Number of results to skip
   * @returns {Promise<Array>} Array of session metadata
   */
  async findAll(options = {}) {
    try {
      const { projectPath, limit, offset } = options;

      if (!projectPath) {
        throw new Error('projectPath is required for session queries');
      }

      let sessions = sessionMetadataDb.getSessionsByProject(projectPath);

      // Apply pagination if specified
      if (offset) {
        sessions = sessions.slice(offset);
      }
      if (limit) {
        sessions = sessions.slice(0, limit);
      }

      return sessions;
    } catch (error) {
      throw new Error(`Failed to find sessions: ${error.message}`);
    }
  }

  /**
   * Find sessions by project path
   * @param {string} projectPath - The project path
   * @param {Object} [options] - Additional options
   * @returns {Promise<Array>} Array of sessions
   */
  async findByProject(projectPath, options = {}) {
    return this.findAll({ projectPath, ...options });
  }

  /**
   * Create or update session metadata
   * @param {Object} data - Session data
   * @param {string} data.sessionId - The session ID
   * @param {string} data.projectPath - The project path
   * @param {Object} [data.permissionPolicy] - Permission policy
   * @param {string} [data.model] - AI model
   * @returns {Promise<Object>} The created/updated session
   */
  async create(data) {
    try {
      const { sessionId, projectPath, permissionPolicy, model } = data;

      if (!sessionId || !projectPath) {
        throw new Error('sessionId and projectPath are required');
      }

      const result = sessionMetadataDb.saveSessionMetadata(sessionId, projectPath, {
        permissionPolicy,
        model
      });

      return result;
    } catch (error) {
      throw new Error(`Failed to create session: ${error.message}`);
    }
  }

  /**
   * Update session metadata
   * @param {string} sessionId - The session ID
   * @param {Object} data - Data to update
   * @returns {Promise<boolean>} True if updated
   */
  async update(sessionId, data) {
    try {
      // Get existing session to preserve projectPath
      const existingSession = await this.findById(sessionId);
      if (!existingSession) {
        return false;
      }

      // Update by creating/saving with new data
      sessionMetadataDb.saveSessionMetadata(sessionId, existingSession.project_path, data);
      return true;
    } catch (error) {
      throw new Error(`Failed to update session ${sessionId}: ${error.message}`);
    }
  }

  /**
   * Delete session metadata
   * @param {string} sessionId - The session ID
   * @returns {Promise<boolean>} True if deleted
   */
  async delete(sessionId) {
    try {
      return sessionMetadataDb.deleteSessionMetadata(sessionId);
    } catch (error) {
      throw new Error(`Failed to delete session ${sessionId}: ${error.message}`);
    }
  }

  /**
   * Count sessions by project
   * @param {Object} options - Query options
   * @param {string} options.projectPath - The project path
   * @returns {Promise<number>} Number of sessions
   */
  async count(options = {}) {
    try {
      const { projectPath } = options;
      if (!projectPath) {
        throw new Error('projectPath is required for session count');
      }

      const sessions = sessionMetadataDb.getSessionsByProject(projectPath);
      return sessions.length;
    } catch (error) {
      throw new Error(`Failed to count sessions: ${error.message}`);
    }
  }

  /**
   * Get permission policy for a session
   * @param {string} sessionId - The session ID
   * @returns {Promise<Object|null>} The permission policy or null
   */
  async getPermissionPolicy(sessionId) {
    try {
      return sessionMetadataDb.getPermissionPolicy(sessionId);
    } catch (error) {
      throw new Error(`Failed to get permission policy for ${sessionId}: ${error.message}`);
    }
  }
}

export default new SessionRepository();