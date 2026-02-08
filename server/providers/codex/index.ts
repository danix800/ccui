/**
 * Codex Provider
 *
 * Provider implementation for OpenAI Codex CLI sessions.
 * Codex stores sessions in JSONL files (~/.codex/sessions/).
 * This provider is read-only - sessions are created through Codex CLI.
 *
 * @module providers/codex
 */

import BaseProvider, {
  type ProviderCapabilities,
  type SessionCreateOptions,
  type SessionQueryOptions,
  type MessageSendOptions,
  type MessageQueryOptions,
  type MessagesResponse
} from '../base-provider.js';
import type { Session } from '../../../types/index.js';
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
  constructor(config: Record<string, any> = {}) {
    super(config);
    this.name = 'codex';
  }

  /**
   * Gets the capabilities supported by Codex provider
   * @returns Provider capabilities
   */
  getCapabilities(): ProviderCapabilities {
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
   * @param projectPath - Project path
   * @param options - Session options
   * @throws Error always throws - sessions must be created via Codex CLI
   */
  async createSession(projectPath: string, options: SessionCreateOptions = {}): Promise<Session> {
    // Codex sessions are created through Codex CLI, not via API
    throw new Error('Codex sessions must be created through Codex CLI, not through this interface');
  }

  /**
   * Gets a specific session by ID
   * @param sessionId - Session identifier
   * @param options - Additional options
   * @returns Session data or null if not found
   */
  async getSession(sessionId: string, options: SessionQueryOptions = {}): Promise<Session | null> {
    try {
      const codexSessionsDir = path.join(os.homedir(), '.codex', 'sessions');

      // Find session file by searching through all JSONL files
      const findSessionFile = async (dir: string): Promise<string | null> => {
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
        session_id: sessionData.id,
        project_path: sessionData.cwd,
        created_at: new Date(sessionData.timestamp).toISOString(),
        updated_at: new Date(sessionData.timestamp).toISOString(),
        status: 'completed' as const, // All Codex sessions are completed JSONL files
        messageCount: sessionData.messageCount || 0,
        model: sessionData.model,
        metadata: {
          filePath: sessionFilePath,
          provider: 'codex',
          git: sessionData.git,
          summary: sessionData.summary || 'Codex Session',
          lastActivity: new Date(sessionData.timestamp).toISOString()
        }
      };

    } catch (error: any) {
      console.error(`CodexProvider.getSession error for ${sessionId}:`, error);
      return null;
    }
  }

  /**
   * Lists all sessions for a project
   * @param projectPath - Project directory path
   * @param options - Query options
   * @returns Array of sessions
   */
  async listSessions(projectPath: string, options: SessionQueryOptions = {}): Promise<Session[]> {
    try {
      const { limit = 5, offset = 0 } = options;

      // Use existing getCodexSessions function
      const codexSessions = await getCodexSessions(projectPath, { limit: limit + offset });

      // Apply offset by slicing the array
      const paginatedSessions = codexSessions.slice(offset, offset + limit);

      // Convert to provider format
      return paginatedSessions.map(session => ({
        id: session.id,
        session_id: session.id,
        project_path: session.cwd,
        created_at: new Date(session.lastActivity).toISOString(),
        updated_at: new Date(session.lastActivity).toISOString(),
        status: 'completed' as const,
        messageCount: session.messageCount,
        model: session.model,
        metadata: {
          filePath: session.filePath,
          provider: 'codex',
          summary: session.summary,
          lastActivity: new Date(session.lastActivity).toISOString()
        }
      }));

    } catch (error: any) {
      console.error(`CodexProvider.listSessions error for ${projectPath}:`, error);
      return [];
    }
  }

  /**
   * Deletes a session
   * @param sessionId - Session identifier
   * @param options - Additional options
   * @returns True if deleted successfully
   * @throws Error if deletion fails
   */
  async deleteSession(sessionId: string, options: SessionQueryOptions = {}): Promise<boolean> {
    try {
      await deleteCodexSession(sessionId);
      return true;
    } catch (error: any) {
      console.error(`CodexProvider.deleteSession error for ${sessionId}:`, error);
      throw error;
    }
  }

  /**
   * Sends a message to a session - Not supported for Codex
   * @param sessionId - Session identifier
   * @param message - Message content
   * @param options - Message options
   * @throws Error always throws - Codex sessions are read-only
   */
  async sendMessage(sessionId: string, message: string, options: MessageSendOptions = {}): Promise<any> {
    throw new Error('Codex sessions are read-only - messages cannot be sent to completed sessions');
  }

  /**
   * Gets messages from a session
   * @param sessionId - Session identifier
   * @param options - Query options
   * @returns Messages with pagination info
   */
  async getMessages(sessionId: string, options: MessageQueryOptions = {}): Promise<MessagesResponse> {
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
      } as MessagesResponse & { tokenUsage?: any };

    } catch (error: any) {
      console.error(`CodexProvider.getMessages error for ${sessionId}:`, error);
      return { messages: [], total: 0, hasMore: false };
    }
  }

  /**
   * Checks if Codex provider is available
   * @returns True if ~/.codex directory exists
   */
  async isAvailable(): Promise<boolean> {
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
   * @param sessionId - Session identifier
   * @returns Always returns 'completed' (Codex sessions are static JSONL files)
   */
  async getStatus(sessionId: string): Promise<string> {
    // All Codex sessions are completed static files
    return 'completed';
  }

  /**
   * Aborts a session - Not supported for Codex
   * @param sessionId - Session identifier
   * @throws Error always throws - sessions cannot be aborted
   */
  async abortSession(sessionId: string): Promise<boolean> {
    throw new Error('Codex sessions cannot be aborted - they are static JSONL files');
  }

  /**
   * Resumes a session - Not supported for Codex
   * @param sessionId - Session identifier
   * @param options - Resume options
   * @throws Error always throws - sessions cannot be resumed
   */
  async resumeSession(sessionId: string, options: SessionCreateOptions = {}): Promise<Session> {
    throw new Error('Codex sessions cannot be resumed - they are static JSONL files');
  }
}

export default CodexProvider;