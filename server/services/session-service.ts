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
  deleteAllSessions as deleteAllClaudeSessions,
} from '../projects/claude-sessions.js';
import { getCursorSessions } from '../projects/cursor-sessions.js';
import {
  getCodexSessions,
  getCodexSessionMessages,
  deleteCodexSession,
} from '../projects/codex-sessions.js';
import type {
  PermissionPolicy,
  CreateSessionOptions,
  Session,
  CreateSessionResponse,
} from '../providers/base-provider.js';

interface SessionData {
  id: string;
  provider?: string;
  projectPath?: string;
  projectName?: string;
  permissionPolicy?: PermissionPolicy;
  model?: string;
  createdAt?: string;
  updatedAt?: string;
  summary?: string;
}

interface SessionGetOptions {
  projectPath?: string;
  provider?: string;
}

interface SessionListOptions {
  limit?: number;
  offset?: number;
  provider?: string;
}

interface SessionListResult {
  sessions: any[];
  hasMore: boolean;
  total: number;
  offset?: number;
  limit?: number;
}

interface SessionDeleteOptions {
  projectName: string;
  provider?: string;
}

interface SendMessageOptions {
  provider?: string;
  projectPath?: string;
  permissionPolicy?: PermissionPolicy;
  [key: string]: any;
}

interface ResumeSessionOptions {
  provider?: string;
  [key: string]: any;
}

interface SessionMetadata {
  project_path: string;
  permission_policy?: PermissionPolicy;
  model?: string;
  created_at: string;
  updated_at: string;
}

/**
 * Session Service class
 * Provides unified session management across all providers
 */
class SessionService {
  private activeSessions: Map<string, SessionData>;

  constructor() {
    this.activeSessions = new Map();
  }

  /**
   * Creates a new session for a project
   *
   * @param projectPath - Path to the project directory
   * @param providerName - Provider name ('claude', 'cursor', 'codex')
   * @param options - Session creation options
   * @returns Created session data
   * @throws Error If session creation fails
   */
  async createSession(
    projectPath: string,
    providerName = 'claude',
    options: CreateSessionOptions = {}
  ): Promise<SessionData> {
    const provider = getProvider(providerName);
    const capabilities = provider.getCapabilities();

    // Check if provider supports session creation
    if (capabilities.readOnly) {
      throw new Error(
        `Provider '${providerName}' is read-only and does not support session creation`
      );
    }

    // Create session via provider
    const session: CreateSessionResponse = await provider.createSession(projectPath, options);

    // Persist session metadata to database
    if (session && session.sessionId) {
      try {
        sessionMetadataDb.saveSessionMetadata(session.sessionId, projectPath, {
          permissionPolicy: options.permissionPolicy || { mode: 'manual' },
          model: options.model,
        });
      } catch (err) {
        console.error('[SessionService] Failed to save session metadata:', (err as Error).message);
      }

      // Track active session
      const sessionData: SessionData = {
        id: session.sessionId,
        provider: providerName,
        projectPath,
      };
      this.activeSessions.set(session.sessionId, sessionData);
    }

    return {
      id: session.sessionId || '',
      provider: providerName,
      projectPath,
    };
  }

  /**
   * Gets a session by ID
   *
   * @param sessionId - Session identifier
   * @param options - Additional options
   * @returns Session data or null if not found
   */
  async getSession(
    sessionId: string,
    options: SessionGetOptions = {}
  ): Promise<SessionData | null> {
    // Check active sessions first
    if (this.activeSessions.has(sessionId)) {
      return this.activeSessions.get(sessionId)!;
    }

    // If provider is specified, use it directly
    if (options.provider) {
      const provider = getProvider(options.provider);
      const session: Session | null = await provider.getSession(sessionId, options);
      if (session) {
        return {
          id: session.id,
          provider: options.provider,
          projectPath: session.projectPath,
        };
      }
    }

    // Try to get metadata from database
    const metadata: any = sessionMetadataDb.getSessionMetadata(sessionId);
    if (metadata) {
      return {
        id: sessionId,
        projectPath: metadata.project_path,
        permissionPolicy: metadata.permission_policy,
        model: metadata.model,
        createdAt: metadata.created_at,
        updatedAt: metadata.updated_at,
      };
    }

    // Try each provider
    for (const providerName of listProviders()) {
      try {
        const provider = getProvider(providerName);
        const session: Session | null = await provider.getSession(sessionId, options);
        if (session) {
          return {
            id: session.id,
            provider: providerName,
            projectPath: session.projectPath,
          };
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
   * @param projectName - Encoded project name
   * @param options - Query options
   * @returns Sessions with pagination info
   */
  async listSessions(
    projectName: string,
    options: SessionListOptions = {}
  ): Promise<SessionListResult> {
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
        limit,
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
        limit,
      };
    }

    return { sessions: [], hasMore: false, total: 0 };
  }

  /**
   * Deletes a session
   *
   * @param sessionId - Session identifier
   * @param options - Additional options
   * @returns True if deleted successfully
   * @throws Error If deletion fails
   */
  async deleteSession(sessionId: string, options: SessionDeleteOptions): Promise<boolean> {
    const { projectName, provider = 'claude' } = options;

    if (!projectName) {
      throw new Error('projectName is required for session deletion');
    }

    // Delete from provider's storage
    if (provider === 'claude') {
      await deleteClaudeSession(projectName, sessionId);
    } else if (provider === 'codex') {
      await deleteCodexSession(sessionId); // Only takes sessionId
    } else {
      // Try using the provider interface
      const providerInstance = getProvider(provider);
      await providerInstance.deleteSession(sessionId, { projectPath: projectName });
    }

    // Clean up database metadata
    try {
      sessionMetadataDb.deleteSessionMetadata(sessionId);
    } catch (err) {
      console.error('[SessionService] Failed to delete session metadata:', (err as Error).message);
    }

    // Remove from active sessions
    this.activeSessions.delete(sessionId);

    return true;
  }

  /**
   * Deletes all sessions for a project
   *
   * @param projectName - Project name
   * @param provider - Provider name
   * @returns True if deleted successfully
   */
  async deleteAllSessions(projectName: string, provider = 'claude'): Promise<boolean> {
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
   * @param sessionId - Session identifier
   * @param message - Message content to send
   * @param options - Message options
   * @returns Response data
   * @throws Error If message sending fails
   */
  async sendMessage(
    sessionId: string,
    message: string,
    options: SendMessageOptions = {}
  ): Promise<any> {
    const { provider: providerName = 'claude', projectPath, permissionPolicy } = options;

    const provider = getProvider(providerName);
    const capabilities = provider.getCapabilities();

    // Check if provider supports message sending
    if (capabilities.readOnly) {
      throw new Error(
        `Provider '${providerName}' is read-only and does not support message sending`
      );
    }

    // Use stored permission policy if not provided
    let effectivePolicy: PermissionPolicy | undefined = permissionPolicy;
    if (!effectivePolicy) {
      const storedPolicy = this.getSessionPermissionPolicy(sessionId);
      effectivePolicy = storedPolicy || undefined;
    }

    return await provider.sendMessage(sessionId, message, {
      ...options,
      permissionPolicy: effectivePolicy,
    });
  }

  /**
   * Aborts a running session
   *
   * @param sessionId - Session identifier
   * @param providerName - Provider name
   * @returns True if aborted successfully
   */
  async abortSession(sessionId: string, providerName = 'claude'): Promise<boolean> {
    const provider = getProvider(providerName);
    return await provider.abortSession(sessionId);
  }

  /**
   * Resumes a session
   *
   * @param sessionId - Session identifier
   * @param options - Resume options
   * @returns Resumed session data
   */
  async resumeSession(sessionId: string, options: ResumeSessionOptions = {}): Promise<SessionData> {
    const { provider: providerName = 'claude' } = options;
    const provider = getProvider(providerName);
    const session = await provider.resumeSession(sessionId, options);
    // Convert Session to SessionData
    return {
      id: session.id,
      provider: providerName,
      projectPath: session.projectPath,
      createdAt:
        session.createdAt instanceof Date ? session.createdAt.toISOString() : session.createdAt,
      summary: session.summary,
    } as SessionData;
  }

  /**
   * Gets the permission policy for a session
   *
   * @param sessionId - Session identifier
   * @returns Permission policy or null if not found
   */
  getSessionPermissionPolicy(sessionId: string): PermissionPolicy | null {
    // Check active sessions first
    const activeSession = this.activeSessions.get(sessionId);
    if (activeSession?.permissionPolicy) {
      return activeSession.permissionPolicy;
    }

    // Fall back to database
    const policy = sessionMetadataDb.getPermissionPolicy(sessionId);
    // Handle type compatibility between database and provider PermissionPolicy
    return policy as PermissionPolicy | null;
  }

  /**
   * Sets a summary for a session
   *
   * @param sessionId - Session identifier
   * @param summary - Session summary
   * @returns True if set successfully
   */
  setSessionSummary(sessionId: string, summary: string): boolean {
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
   * @returns Array of active session info
   */
  getActiveSessions(): SessionData[] {
    return Array.from(this.activeSessions.values());
  }

  /**
   * Checks if a session is active
   *
   * @param sessionId - Session identifier
   * @returns True if session is active
   */
  isSessionActive(sessionId: string): boolean {
    return this.activeSessions.has(sessionId);
  }

  /**
   * Tracks an active session
   *
   * @param sessionId - Session identifier
   * @param sessionData - Session data
   */
  trackSession(sessionId: string, sessionData: SessionData): void {
    this.activeSessions.set(sessionId, sessionData);
  }

  /**
   * Untracks an active session
   *
   * @param sessionId - Session identifier
   */
  untrackSession(sessionId: string): void {
    this.activeSessions.delete(sessionId);
  }
}

// Export singleton instance
const sessionService = new SessionService();
export default sessionService;

// Named exports for flexibility
export { SessionService };
