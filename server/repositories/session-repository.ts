import { sessionMetadataDb } from '../database/sessions.js';

import { BaseRepository } from './base-repository.js';

import type { QueryOptions } from './base-repository.js';

// Session-related types
export interface SessionMetadata {
  session_id: string;
  project_path: string;
  permission_policy?: any;
  model?: string;
  created_at?: string;
  updated_at?: string;
}

export interface SessionQueryOptions extends QueryOptions {
  projectPath?: string;
}

export interface SessionCreateData {
  sessionId: string;
  projectPath: string;
  permissionPolicy?: any;
  model?: string;
}

/**
 * Session Repository
 *
 * Provides data access abstraction for session-related operations.
 * Wraps the existing sessionMetadataDb and messageIndexDb functionality.
 */
class SessionRepository extends BaseRepository<SessionMetadata, string> {
  constructor() {
    super('session_metadata');
  }

  /**
   * Find a session by ID
   * @param sessionId - The session ID
   * @returns The session metadata or null if not found
   */
  async findById(sessionId: string): Promise<SessionMetadata | null> {
    try {
      const result = sessionMetadataDb.getSessionMetadata(sessionId);
      if (!result) {
        return null;
      }
      return {
        session_id: result.session_id,
        project_path: result.project_path,
        permission_policy: result.permission_policy,
        model: result.model ?? undefined,
        created_at: result.created_at,
        updated_at: result.updated_at,
      };
    } catch (error) {
      throw new Error(`Failed to find session ${sessionId}: ${(error as Error).message}`);
    }
  }

  /**
   * Find all sessions for a project
   * @param options - Query options
   * @returns Array of session metadata
   */
  async findAll(options: SessionQueryOptions = {}): Promise<SessionMetadata[]> {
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

      return sessions.map((s: any) => ({
        session_id: s.session_id,
        project_path: s.project_path,
        permission_policy: s.permission_policy,
        model: s.model,
        created_at: s.created_at,
        updated_at: s.updated_at,
      }));
    } catch (error) {
      throw new Error(`Failed to find sessions: ${(error as Error).message}`);
    }
  }

  /**
   * Find sessions by project path
   * @param projectPath - The project path
   * @param options - Additional options
   * @returns Array of sessions
   */
  async findByProject(
    projectPath: string,
    options: Omit<SessionQueryOptions, 'projectPath'> = {}
  ): Promise<SessionMetadata[]> {
    return this.findAll({ projectPath, ...options });
  }

  /**
   * Create or update session metadata
   * @param data - Session data
   * @returns The created/updated session
   */
  async create(data: SessionCreateData): Promise<SessionMetadata> {
    try {
      const { sessionId, projectPath, permissionPolicy, model } = data;

      if (!sessionId || !projectPath) {
        throw new Error('sessionId and projectPath are required');
      }

      sessionMetadataDb.saveSessionMetadata(sessionId, projectPath, {
        permissionPolicy,
        model,
      });

      return {
        session_id: sessionId,
        project_path: projectPath,
        permission_policy: permissionPolicy,
        model: model,
      };
    } catch (error) {
      throw new Error(`Failed to create session: ${(error as Error).message}`);
    }
  }

  /**
   * Update session metadata
   * @param sessionId - The session ID
   * @param data - Data to update
   * @returns True if updated
   */
  async update(sessionId: string, data: Partial<SessionMetadata>): Promise<boolean> {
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
      throw new Error(`Failed to update session ${sessionId}: ${(error as Error).message}`);
    }
  }

  /**
   * Delete session metadata
   * @param sessionId - The session ID
   * @returns True if deleted
   */
  async delete(sessionId: string): Promise<boolean> {
    try {
      return sessionMetadataDb.deleteSessionMetadata(sessionId);
    } catch (error) {
      throw new Error(`Failed to delete session ${sessionId}: ${(error as Error).message}`);
    }
  }

  /**
   * Count sessions by project
   * @param options - Query options
   * @returns Number of sessions
   */
  async count(options: SessionQueryOptions = {}): Promise<number> {
    try {
      const { projectPath } = options;
      if (!projectPath) {
        throw new Error('projectPath is required for session count');
      }

      const sessions = sessionMetadataDb.getSessionsByProject(projectPath);
      return sessions.length;
    } catch (error) {
      throw new Error(`Failed to count sessions: ${(error as Error).message}`);
    }
  }

  /**
   * Get permission policy for a session
   * @param sessionId - The session ID
   * @returns The permission policy or null
   */
  async getPermissionPolicy(sessionId: string): Promise<any | null> {
    try {
      return sessionMetadataDb.getPermissionPolicy(sessionId);
    } catch (error) {
      throw new Error(
        `Failed to get permission policy for ${sessionId}: ${(error as Error).message}`
      );
    }
  }
}

export default new SessionRepository();
