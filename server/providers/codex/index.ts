/**
 * Codex Provider
 *
 * Provider implementation for OpenAI Codex CLI sessions.
 * Codex stores sessions in JSONL files (~/.codex/sessions/).
 * This provider is read-only - sessions are created through Codex CLI.
 *
 * @module providers/codex
 */

import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import {
  getCodexSessions,
  getCodexSessionMessages,
  deleteCodexSession,
  parseCodexSessionFile,
} from '../../projects/codex-sessions.js';
import { BaseProvider } from '../base-provider.js';

import type {
  ProviderSession,
  SessionStatus,
  ProviderCapabilities,
  CreateSessionOptions,
  CreateSessionResponse,
  SessionOperationOptions,
  SessionQueryOptions,
  MessageOptions,
  SendMessageResponse,
  MessageQueryOptions,
  MessagesResponse,
  ResumeSessionOptions,
} from '../base-provider.js';

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unknown error';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Codex session data from JSONL parser
 */
interface CodexSessionData {
  id: string;
  cwd?: string;
  timestamp?: string;
  summary?: string;
  messageCount?: number;
  model?: string;
  git?: unknown;
}

/**
 * Codex sessions list response from getCodexSessions
 */
interface CodexSessionsResponse {
  id: string;
  cwd?: string;
  lastActivity: Date;
  summary: string;
  messageCount: number;
  model?: string;
  filePath?: string;
  provider: 'codex';
}

/**
 * Codex provider implementation
 */
class CodexProvider extends BaseProvider {
  constructor(config: Record<string, unknown> = {}) {
    super(config);
    this.name = 'codex';
  }

  /**
   * Gets the capabilities supported by Codex provider
   * @returns Provider capabilities
   */
  getCapabilities(): ProviderCapabilities {
    return {
      streaming: false, // No streaming - read-only access to JSONL files
      permissions: false, // No permission workflow
      mcpTools: false, // Codex has its own tool system
      persistentQueries: false,
      configuration: false, // No configuration through UI
      readOnly: true, // Sessions are read-only (created via Codex CLI)
    };
  }

  /**
   * Creates a session - Not supported for Codex
   * @param projectPath - Project path
   * @param options - Session options
   * @throws Always throws - sessions must be created via Codex CLI
   */
  async createSession(
    projectPath: string,
    _options: CreateSessionOptions = {}
  ): Promise<CreateSessionResponse> {
    // Codex sessions are created through Codex CLI, not via API
    throw new Error('Codex sessions must be created through Codex CLI, not through this interface');
  }

  /**
   * Gets a specific session by ID
   * @param sessionId - Session identifier
   * @param options - Additional options
   * @returns Session data or null if not found
   */
  async getSession(
    sessionId: string,
    _options: SessionOperationOptions = {}
  ): Promise<ProviderSession | null> {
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
        } catch (_error) {
          // Skip directories we can't read
        }
        return null;
      };

      const sessionFilePath = await findSessionFile(codexSessionsDir);
      if (!sessionFilePath) {
        return null;
      }

      // Parse the session file to get metadata
      const sessionData = (await parseCodexSessionFile(sessionFilePath)) as CodexSessionData | null;
      if (!sessionData || sessionData.id !== sessionId) {
        return null;
      }

      // Convert to provider format
      return {
        id: sessionData.id,
        projectPath: sessionData.cwd || '',
        status: 'completed', // All Codex sessions are completed JSONL files
        createdAt: sessionData.timestamp ? new Date(sessionData.timestamp) : new Date(),
        lastActivity: sessionData.timestamp ? new Date(sessionData.timestamp) : new Date(),
        summary: sessionData.summary || 'Codex Session',
        messageCount: sessionData.messageCount || 0,
        model: sessionData.model,
        metadata: {
          filePath: sessionFilePath,
          provider: 'codex',
          git: sessionData.git,
        },
      };
    } catch (error: unknown) {
      console.error(`CodexProvider.getSession error for ${sessionId}:`, getErrorMessage(error));
      return null;
    }
  }

  /**
   * Lists all sessions for a project
   * @param projectPath - Project directory path
   * @param options - Query options
   * @returns Array of sessions
   */
  async listSessions(
    projectPath: string,
    options: SessionQueryOptions = {}
  ): Promise<ProviderSession[]> {
    try {
      const { limit = 5, offset = 0 } = options;

      // Use existing getCodexSessions function
      const codexSessions = (await getCodexSessions(projectPath, {
        limit: limit + offset,
      })) as unknown as CodexSessionsResponse[];

      // Apply offset by slicing the array
      const paginatedSessions = codexSessions.slice(offset, offset + limit);

      // Convert to provider format
      return paginatedSessions.map((session) => ({
        id: session.id,
        projectPath: session.cwd || '',
        status: 'completed' as SessionStatus,
        createdAt:
          session.lastActivity instanceof Date
            ? session.lastActivity
            : new Date(session.lastActivity),
        lastActivity:
          session.lastActivity instanceof Date
            ? session.lastActivity
            : new Date(session.lastActivity),
        summary: session.summary,
        messageCount: session.messageCount,
        model: session.model,
        metadata: {
          filePath: session.filePath,
          provider: 'codex',
        },
      }));
    } catch (error: unknown) {
      console.error(`CodexProvider.listSessions error for ${projectPath}:`, getErrorMessage(error));
      return [];
    }
  }

  /**
   * Deletes a session
   * @param sessionId - Session identifier
   * @param options - Additional options
   * @returns True if deleted successfully
   * @throws If deletion fails
   */
  async deleteSession(sessionId: string, _options: SessionOperationOptions = {}): Promise<boolean> {
    try {
      await deleteCodexSession(sessionId);
      return true;
    } catch (error: unknown) {
      console.error(`CodexProvider.deleteSession error for ${sessionId}:`, getErrorMessage(error));
      throw error;
    }
  }

  /**
   * Sends a message to a session - Not supported for Codex
   * @param sessionId - Session identifier
   * @param message - Message content
   * @param options - Message options
   * @throws Always throws - Codex sessions are read-only
   */
  async sendMessage(
    sessionId: string,
    message: string,
    _options: MessageOptions = {}
  ): Promise<SendMessageResponse> {
    throw new Error('Codex sessions are read-only - messages cannot be sent to completed sessions');
  }

  /**
   * Gets messages from a session
   * @param sessionId - Session identifier
   * @param options - Query options
   * @returns Messages with pagination info
   */
  async getMessages(
    sessionId: string,
    options: MessageQueryOptions = {}
  ): Promise<MessagesResponse> {
    try {
      const { limit, offset = 0 } = options;

      // Use existing getCodexSessionMessages function
      const result: unknown = await getCodexSessionMessages(sessionId, limit ?? undefined, offset);
      const record = isRecord(result) ? result : {};
      const messages = Array.isArray(record.messages) ? record.messages : [];
      const total = typeof record.total === 'number' ? record.total : 0;
      const hasMore = typeof record.hasMore === 'boolean' ? record.hasMore : false;

      // Return in provider format (getCodexSessionMessages already returns correct format)
      return {
        messages: messages as unknown as MessagesResponse['messages'],
        total,
        hasMore,
        tokenUsage: record.tokenUsage,
      } as MessagesResponse;
    } catch (error: unknown) {
      console.error(`CodexProvider.getMessages error for ${sessionId}:`, getErrorMessage(error));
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
    } catch (_error) {
      // .codex directory or sessions subdirectory doesn't exist
      return false;
    }
  }

  /**
   * Gets the status of a session
   * @param sessionId - Session identifier
   * @returns Always returns 'completed' (Codex sessions are static JSONL files)
   */
  async getStatus(_sessionId: string): Promise<SessionStatus> {
    // All Codex sessions are completed static files
    return 'completed';
  }

  /**
   * Aborts a session - Not supported for Codex
   * @param sessionId - Session identifier
   * @throws Always throws - sessions cannot be aborted
   */
  async abortSession(_sessionId: string): Promise<boolean> {
    throw new Error('Codex sessions cannot be aborted - they are static JSONL files');
  }

  /**
   * Resumes a session - Not supported for Codex
   * @param sessionId - Session identifier
   * @param options - Resume options
   * @throws Always throws - sessions cannot be resumed
   */
  async resumeSession(
    _sessionId: string,
    _options: ResumeSessionOptions = {}
  ): Promise<ProviderSession> {
    throw new Error('Codex sessions cannot be resumed - they are static JSONL files');
  }
}

export default CodexProvider;
