/**
 * Session Service
 *
 * Business logic layer for session management.
 * Orchestrates between providers, database, and manages session lifecycle.
 *
 * @module services/session-service
 */

import { toSessionListItem } from '@server/adapters/session-list-item';
import { sessionMetadataDb } from '@server/database/sessions';
import {
  getSessions as getClaudeSessions,
  deleteSession as deleteClaudeSession,
  deleteAllSessions as deleteAllClaudeSessions,
} from '@server/projects/claude-sessions';
import { getCodexSessions, deleteCodexSession } from '@server/projects/codex-sessions';
import { getCursorSessions } from '@server/projects/cursor-sessions';
import { getDshSessions } from '@server/projects/dsh-sessions';
import { extractProjectDirectory } from '@server/projects/index';
import { getOpencodeSessions } from '@server/projects/opencode-sessions';
import { getProvider, listProviders } from '@server/providers/index';
import appSessionService from '@server/services/app-session-service';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

import type { DbSessionMetadataWithPolicy } from '@server/database/sessions';
import type { ClaudeProviderSessionMeta } from '@server/projects/claude-sessions';
import type {
  PermissionPolicy,
  CreateSessionOptions,
  ProviderSession,
  CreateSessionResponse,
  MessageOptions as ProviderMessageOptions,
  ResumeSessionOptions as ProviderResumeSessionOptions,
  SendMessageResponse,
} from '@server/providers/base-provider';
import type { SessionDetailDto, SessionListResultDto } from '@shared/models/api/session';
import type { SessionListItem } from '@shared/models/index';
import type { SessionProvider } from '@shared/models/internal';

function normalizeSessionProvider(value: unknown): SessionProvider | undefined {
  if (
    value === 'claude' ||
    value === 'cursor' ||
    value === 'codex' ||
    value === 'opencode' ||
    value === 'dsh'
  ) {
    return value;
  }
  return undefined;
}

type TrackedSessionDetail = SessionDetailDto & { permissionPolicy?: PermissionPolicy };

interface SessionGetOptions {
  projectPath?: string;
  provider?: string;
}

interface SessionListOptions {
  limit?: number;
  offset?: number;
  provider?: string;
}

interface SessionDeleteOptions {
  projectName: string;
  provider?: string;
}

type SendMessageOptions = ProviderMessageOptions & { provider?: string };

type ResumeSessionOptions = ProviderResumeSessionOptions & { provider?: string };

/**
 * Session Service class
 * Provides unified session management across all providers
 */
class SessionService {
  private activeSessions: Map<string, TrackedSessionDetail>;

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
  ): Promise<SessionDetailDto> {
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
      } catch (_err) {
        log.error('Failed to save session metadata', { err: (_err as Error).message });
      }

      // Track active session
      const sessionData: TrackedSessionDetail = {
        id: session.sessionId,
        provider: normalizeSessionProvider(providerName),
        projectPath,
      };
      this.activeSessions.set(session.sessionId, sessionData);
    }

    return {
      id: session.sessionId || '',
      provider: normalizeSessionProvider(providerName),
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
  ): Promise<SessionDetailDto | null> {
    // Check active sessions first
    if (this.activeSessions.has(sessionId)) {
      return this.activeSessions.get(sessionId)!;
    }

    // If provider is specified, use it directly
    if (options.provider) {
      const provider = getProvider(options.provider);
      const session: ProviderSession | null = await provider.getSession(sessionId, options);
      if (session) {
        return {
          id: session.id,
          provider: normalizeSessionProvider(options.provider),
          projectPath: session.projectPath,
        };
      }
    }

    // Try to get metadata from database
    const metadata: DbSessionMetadataWithPolicy | undefined =
      sessionMetadataDb.getSessionMetadata(sessionId);
    if (metadata) {
      return {
        id: sessionId,
        projectPath: metadata.project_path,
        permissionPolicy: metadata.permission_policy,
        model: metadata.model || undefined,
        createdAt: metadata.created_at,
        updatedAt: metadata.updated_at,
      };
    }

    // Try each provider
    for (const providerName of listProviders()) {
      try {
        const provider = getProvider(providerName);
        const session: ProviderSession | null = await provider.getSession(sessionId, options);
        if (session) {
          return {
            id: session.id,
            provider: normalizeSessionProvider(providerName),
            projectPath: session.projectPath,
          };
        }
      } catch (_err) {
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
  ): Promise<SessionListResultDto> {
    const { limit = 20, offset = 0, provider = 'all' } = options;

    const toIsoString = (value: unknown): string | null => {
      if (!value) return null;
      if (value instanceof Date) {
        const ms = value.getTime();
        return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
      }
      if (typeof value === 'string') {
        const d = new Date(value);
        return Number.isFinite(d.getTime()) ? d.toISOString() : null;
      }
      if (typeof value === 'number') {
        return Number.isFinite(value) ? new Date(value).toISOString() : null;
      }
      return null;
    };

    if (provider === 'all') {
      const projectPath = await extractProjectDirectory(projectName);
      const [claudeResult, cursorSessions, codexSessions, opencodeSessions, dshSessions] =
        await Promise.all([
          getClaudeSessions(projectName, 100000, 0),
          getCursorSessions(projectPath),
          getCodexSessions(projectPath, { limit: 0 }),
          getOpencodeSessions(projectPath, { limit: 0, includeMessageCount: false }),
          getDshSessions(projectPath, { limit: 0, includeMessageCount: false }),
        ]);

      const [claudeItems, cursorItems, codexItems, opencodeItems, dshItems] = await Promise.all([
        Promise.all(
          claudeResult.sessions.map(async (s: ClaudeProviderSessionMeta) => {
            const appSession = await appSessionService.ensureAppSessionForProviderSession({
              providerSessionId: s.id,
              projectPath,
              provider: 'claude',
              summary: s.summary ?? null,
              messageCount: s.messageCount ?? 0,
              lastActivity: toIsoString(s.lastActivity),
            });
            if (!appSession) return null;

            return toSessionListItem({
              appSession,
              providerSession: {
                provider: 'claude' as SessionProvider,
                summary: s.summary ?? null,
                lastActivity: s.lastActivity ?? null,
                messageCount: s.messageCount ?? 0,
              },
              projectName,
            });
          })
        ),
        Promise.all(
          cursorSessions.map(async (s) => {
            const appSession = await appSessionService.ensureAppSessionForProviderSession({
              providerSessionId: s.id,
              projectPath,
              provider: 'cursor',
              title: s.name ?? null,
              summary: s.name ?? null,
              messageCount: s.messageCount ?? 0,
              lastActivity: toIsoString(s.lastActivity),
            });
            if (!appSession) return null;

            return toSessionListItem({
              appSession,
              providerSession: {
                provider: 'cursor' as SessionProvider,
                summary: s.name ?? null,
                lastActivity: s.lastActivity ?? null,
                messageCount: s.messageCount ?? 0,
              },
              projectName,
            });
          })
        ),
        Promise.all(
          codexSessions.map(async (s) => {
            const appSession = await appSessionService.ensureAppSessionForProviderSession({
              providerSessionId: s.id,
              projectPath,
              provider: 'codex',
              summary: s.summary ?? null,
              messageCount: s.messageCount ?? 0,
              lastActivity: toIsoString(s.lastActivity),
            });
            if (!appSession) return null;

            return toSessionListItem({
              appSession,
              providerSession: {
                provider: 'codex' as SessionProvider,
                summary: s.summary ?? null,
                lastActivity: s.lastActivity ?? null,
                messageCount: s.messageCount ?? 0,
              },
              projectName,
            });
          })
        ),
        Promise.all(
          opencodeSessions.map(async (s) => {
            const discoveredCount = s.messageCount ?? 0;
            const appSession = await appSessionService.ensureAppSessionForProviderSession({
              providerSessionId: s.id,
              projectPath,
              provider: 'opencode',
              summary: s.summary ?? null,
              messageCount: discoveredCount,
              lastActivity: toIsoString(s.lastActivity),
            });
            if (!appSession) return null;
            const messageCount = Math.max(discoveredCount, appSession.message_count ?? 0);

            return toSessionListItem({
              appSession,
              providerSession: {
                provider: 'opencode' as SessionProvider,
                summary: s.summary ?? null,
                lastActivity: s.lastActivity ?? null,
                messageCount,
              },
              projectName,
            });
          })
        ),
        Promise.all(
          dshSessions.map(async (s) => {
            const discoveredCount = s.messageCount ?? 0;
            const appSession = await appSessionService.ensureAppSessionForProviderSession({
              providerSessionId: s.id,
              projectPath,
              provider: 'dsh',
              summary: s.summary ?? null,
              messageCount: discoveredCount,
              lastActivity: toIsoString(s.lastActivity),
            });
            if (!appSession) return null;
            const messageCount = Math.max(discoveredCount, appSession.message_count ?? 0);

            return toSessionListItem({
              appSession,
              providerSession: {
                provider: 'dsh' as SessionProvider,
                summary: s.summary ?? null,
                lastActivity: s.lastActivity ?? null,
                messageCount,
              },
              projectName,
            });
          })
        ),
      ]);

      const allSessions = [
        ...claudeItems,
        ...cursorItems,
        ...codexItems,
        ...opencodeItems,
        ...dshItems,
      ]
        .filter((s): s is SessionListItem => s !== null)
        .sort((a, b) => new Date(b.lastActivity).getTime() - new Date(a.lastActivity).getTime());

      const total = allSessions.length;
      const paginated = allSessions.slice(offset, offset + limit);
      return {
        sessions: paginated,
        hasMore: offset + limit < total,
        total,
        offset,
        limit,
      };
    }

    // Get sessions from the appropriate source
    if (provider === 'claude') {
      const claudeResult = await getClaudeSessions(projectName, limit, offset);

      const projectPath = await extractProjectDirectory(projectName);
      const sessions = (
        await Promise.all(
          claudeResult.sessions.map(async (s: ClaudeProviderSessionMeta) => {
            const appSession = await appSessionService.ensureAppSessionForProviderSession({
              providerSessionId: s.id,
              projectPath,
              provider: 'claude',
              summary: s.summary ?? null,
              messageCount: s.messageCount ?? 0,
              lastActivity: s.lastActivity ? new Date(s.lastActivity).toISOString() : null,
            });
            if (!appSession) return null;

            return toSessionListItem({
              appSession,
              providerSession: {
                provider: 'claude' as SessionProvider,
                summary: s.summary ?? null,
                lastActivity: s.lastActivity ?? null,
                messageCount: s.messageCount ?? 0,
              },
              projectName,
            });
          })
        )
      ).filter((s): s is SessionListItem => s !== null);

      return { ...claudeResult, sessions };
    }

    if (provider === 'cursor') {
      const projectPath = await extractProjectDirectory(projectName);
      const cursorSessions = await getCursorSessions(projectPath);
      const total = cursorSessions.length;
      const paginated = cursorSessions.slice(offset, offset + limit);
      const sessions = (
        await Promise.all(
          paginated.map(async (s) => {
            const appSession = await appSessionService.ensureAppSessionForProviderSession({
              providerSessionId: s.id,
              projectPath,
              provider: 'cursor',
              title: s.name ?? null,
              summary: s.name ?? null,
              messageCount: s.messageCount ?? 0,
              lastActivity: s.lastActivity ?? null,
            });
            if (!appSession) return null;

            return toSessionListItem({
              appSession,
              providerSession: {
                provider: 'cursor' as SessionProvider,
                summary: s.name ?? null,
                lastActivity: s.lastActivity ?? null,
                messageCount: s.messageCount ?? 0,
              },
              projectName,
            });
          })
        )
      ).filter((s): s is SessionListItem => s !== null);
      return {
        sessions,
        hasMore: offset + limit < total,
        total,
        offset,
        limit,
      };
    }

    if (provider === 'codex') {
      const projectPath = await extractProjectDirectory(projectName);
      const codexSessions = await getCodexSessions(projectPath, { limit: 0 });
      const total = codexSessions.length;
      const paginated = codexSessions.slice(offset, offset + limit);
      const sessions = (
        await Promise.all(
          paginated.map(async (s) => {
            const lastActivity = s.lastActivity ? new Date(s.lastActivity).toISOString() : null;
            const appSession = await appSessionService.ensureAppSessionForProviderSession({
              providerSessionId: s.id,
              projectPath,
              provider: 'codex',
              summary: s.summary ?? null,
              messageCount: s.messageCount ?? 0,
              lastActivity,
            });
            if (!appSession) return null;

            return toSessionListItem({
              appSession,
              providerSession: {
                provider: 'codex' as SessionProvider,
                summary: s.summary ?? null,
                lastActivity: s.lastActivity ?? null,
                messageCount: s.messageCount ?? 0,
              },
              projectName,
            });
          })
        )
      ).filter((s): s is SessionListItem => s !== null);
      return {
        sessions,
        hasMore: offset + limit < total,
        total,
        offset,
        limit,
      };
    }

    if (provider === 'opencode') {
      const projectPath = await extractProjectDirectory(projectName);
      const opencodeSessions = await getOpencodeSessions(projectPath, {
        limit: 0,
        includeMessageCount: false,
      });
      const total = opencodeSessions.length;
      const paginated = opencodeSessions.slice(offset, offset + limit);
      const sessions = (
        await Promise.all(
          paginated.map(async (s) => {
            const discoveredCount = s.messageCount ?? 0;
            const lastActivity = s.lastActivity ? new Date(s.lastActivity).toISOString() : null;
            const appSession = await appSessionService.ensureAppSessionForProviderSession({
              providerSessionId: s.id,
              projectPath,
              provider: 'opencode',
              summary: s.summary ?? null,
              messageCount: discoveredCount,
              lastActivity,
            });
            if (!appSession) return null;
            const messageCount = Math.max(discoveredCount, appSession.message_count ?? 0);

            return toSessionListItem({
              appSession,
              providerSession: {
                provider: 'opencode' as SessionProvider,
                summary: s.summary ?? null,
                lastActivity: s.lastActivity ?? null,
                messageCount,
              },
              projectName,
            });
          })
        )
      ).filter((s): s is SessionListItem => s !== null);
      return {
        sessions,
        hasMore: offset + limit < total,
        total,
        offset,
        limit,
      };
    }

    if (provider === 'dsh') {
      const projectPath = await extractProjectDirectory(projectName);
      const dshSessions = await getDshSessions(projectPath, {
        limit: 0,
        includeMessageCount: false,
      });
      const total = dshSessions.length;
      const paginated = dshSessions.slice(offset, offset + limit);
      const sessions = (
        await Promise.all(
          paginated.map(async (s) => {
            const discoveredCount = s.messageCount ?? 0;
            const lastActivity = s.lastActivity ? new Date(s.lastActivity).toISOString() : null;
            const appSession = await appSessionService.ensureAppSessionForProviderSession({
              providerSessionId: s.id,
              projectPath,
              provider: 'dsh',
              summary: s.summary ?? null,
              messageCount: discoveredCount,
              lastActivity,
            });
            if (!appSession) return null;
            const messageCount = Math.max(discoveredCount, appSession.message_count ?? 0);

            return toSessionListItem({
              appSession,
              providerSession: {
                provider: 'dsh' as SessionProvider,
                summary: s.summary ?? null,
                lastActivity: s.lastActivity ?? null,
                messageCount,
              },
              projectName,
            });
          })
        )
      ).filter((s): s is SessionListItem => s !== null);
      return {
        sessions,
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
    } catch (_err) {
      log.error('Failed to delete session metadata', { err: (_err as Error).message });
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
        } catch (_err) {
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
  ): Promise<SendMessageResponse> {
    const { provider: providerName = 'claude', permissionPolicy } = options;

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
  async resumeSession(
    sessionId: string,
    options: ResumeSessionOptions = {}
  ): Promise<SessionDetailDto> {
    const { provider: providerName = 'claude' } = options;
    const provider = getProvider(providerName);
    const session = await provider.resumeSession(sessionId, options);
    // Convert provider session to a service-layer DTO
    return {
      id: session.id,
      provider: normalizeSessionProvider(providerName),
      projectPath: session.projectPath,
      createdAt:
        session.createdAt instanceof Date ? session.createdAt.toISOString() : session.createdAt,
      summary: session.summary,
    };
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
    return policy;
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
  getActiveSessions(): SessionDetailDto[] {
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
  trackSession(sessionId: string, sessionData: TrackedSessionDetail): void {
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
