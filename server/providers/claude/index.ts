/**
 * Claude Provider
 *
 * Provider implementation for Claude Code CLI via the Agent SDK.
 * This provider supports real-time streaming, permissions, and MCP tools.
 *
 * This is a wrapper around the existing claude-sdk modules to provide a
 * unified interface. It does NOT duplicate logic - it delegates to the
 * existing implementations.
 *
 * @module providers/claude
 */

import {
  queryClaudeSDK,
  abortClaudeSDKSession,
  getSession as getActiveSession,
  getAllSessions,
  getActiveClaudeSDKSessions,
  isClaudeSDKSessionActive,
  setSessionSummary,
  removeSession,
  getSessionPermissionPolicy,
} from '@server/claude-sdk/index';
import { BaseProvider } from '@server/providers/base-provider';
import { createLogger } from '@server/utils/logger';
import { isPlainRecord } from '@shared/utils/record';

import type { ClaudeOptions } from '@server/claude-sdk/index';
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
  WebSocketWriter,
  PermissionPolicy,
} from '@server/providers/base-provider';
import type { UnknownRecord } from '@shared/models/core/common';
import type { WebSocketServer } from 'ws';

const log = createLogger(import.meta.url);

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unknown error';
}

// Import from existing claude-sdk modules

/**
 * Claude SDK session interface (from existing codebase)
 */
interface ClaudeSDKSession {
  sessionId: string;
  projectPath: string;
  status: string;
  startTime: number;
  lastUserInput?: string;
  summary?: string;
  permissionPolicy?: PermissionPolicy;
}

/**
 * Database interface for session metadata
 */
type ClaudeSessionMetadata = {
  projectPath: string;
  createdAt?: string;
} & UnknownRecord;

interface DatabaseInterface {
  getSessionMetadata?: (sessionId: string) => ClaudeSessionMetadata | null;
}

/**
 * Claude provider configuration
 */
interface ClaudeProviderConfig {
  database?: DatabaseInterface | null;
  wsServer?: WebSocketServer | null;
}

/**
 * Claude provider implementation
 * Wraps existing claude-sdk functionality with a unified provider interface
 */
class ClaudeProvider extends BaseProvider {
  private database: DatabaseInterface | null;
  private wsServer: WebSocketServer | null;

  /**
   * Creates a new ClaudeProvider instance
   * @param config - Provider configuration
   */
  constructor(config: ClaudeProviderConfig = {}) {
    super(config);
    this.name = 'claude';
    this.database = config.database || null;
    this.wsServer = config.wsServer || null;
  }

  /**
   * Gets the capabilities supported by Claude provider
   * @returns Provider capabilities
   */
  getCapabilities(): ProviderCapabilities {
    return {
      streaming: true, // Supports real-time message streaming
      permissions: true, // Requires permission approval workflow
      mcpTools: true, // Supports MCP tools
      persistentQueries: true, // Supports persistent query sessions
      configuration: false, // No separate config (uses claude.ai account)
      readOnly: false, // Can send messages
    };
  }

  /**
   * Creates a new session for a project
   * @param projectPath - Path to the project directory
   * @param options - Session creation options
   * @returns Created session data with requestId
   */
  async createSession(
    projectPath: string,
    options: CreateSessionOptions = {}
  ): Promise<CreateSessionResponse> {
    const {
      model,
      initialMessage,
      permissionPolicy = { mode: 'manual' },
      sessionId,
      wsWriter,
    } = options;

    if (!projectPath) {
      throw new Error('projectPath is required');
    }
    if (!initialMessage) {
      throw new Error('initialMessage is required to create a Claude session');
    }

    // Generate a request ID for tracking asynchronous session creation
    const requestId = `req-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

    // Track captured session ID
    let capturedSessionId = sessionId || null;

    // Create a writer that captures session events
    const writer: WebSocketWriter = wsWriter || {
      send: (data: unknown) => {
        const type = isPlainRecord(data) && typeof data.type === 'string' ? data.type : undefined;
        const sessionIdValue =
          isPlainRecord(data) && typeof data.sessionId === 'string' ? data.sessionId : undefined;

        // Capture session ID from session-created event
        if ((type === 'session-created' || type === 'session.created') && sessionIdValue) {
          capturedSessionId = sessionIdValue;
        }
      },
      setSessionId: (id: string) => {
        capturedSessionId = id;
      },
      getSessionId: () => capturedSessionId,
    };

    // Build options for the SDK
    const sdkOptions: ClaudeOptions = {
      cwd: projectPath,
      sessionId,
      model,
      permissionPolicy,
      toolsSettings: {
        allowedTools: [],
        disallowedTools: [],
        skipPermissions: false,
      },
    };

    // Start the query (returns a Promise that completes when the session finishes)
    // We don't await it here as sessions run asynchronously
    const queryPromise = queryClaudeSDK(initialMessage, sdkOptions, writer);

    // Return immediately with tracking info
    return {
      requestId,
      sessionId: capturedSessionId,
      projectPath,
      status: 'starting',
      queryPromise, // Caller can await this if needed
    };
  }

  /**
   * Gets a session by ID
   * @param sessionId - Session identifier
   * @param options - Additional options
   * @returns Session data or null if not found
   */
  async getSession(
    sessionId: string,
    _options: SessionOperationOptions = {}
  ): Promise<ProviderSession | null> {
    // Get from active sessions (in-memory)
    const activeSession = (getActiveSession(sessionId) as ClaudeSDKSession | undefined) ?? null;

    if (activeSession) {
      return {
        id: sessionId,
        projectPath: activeSession.projectPath,
        status: activeSession.status as SessionStatus,
        createdAt: new Date(activeSession.startTime),
        lastActivity: activeSession.startTime ? new Date(activeSession.startTime) : undefined,
        summary: activeSession.summary || undefined,
        metadata: {
          lastUserInput: activeSession.lastUserInput,
          permissionPolicy: activeSession.permissionPolicy,
        },
      };
    }

    // If database is configured, try to get persisted session
    if (this.database && this.database.getSessionMetadata) {
      try {
        const metadata = this.database.getSessionMetadata(sessionId);
        if (metadata) {
          return {
            id: sessionId,
            projectPath: metadata.projectPath,
            status: 'idle' as SessionStatus, // Persisted sessions are not actively running
            createdAt: metadata.createdAt ? new Date(metadata.createdAt) : new Date(),
            metadata: metadata,
          };
        }
      } catch (err: unknown) {
        log.error(`Error getting session from database: ${getErrorMessage(err)}`, { err });
      }
    }

    return null;
  }

  /**
   * Lists all sessions for a project
   * @param projectPath - Path to the project directory
   * @param options - Query options
   * @returns Array of sessions
   */
  async listSessions(
    projectPath: string,
    _options: SessionQueryOptions = {}
  ): Promise<ProviderSession[]> {
    const sessions: ProviderSession[] = [];

    // Get active in-memory sessions
    const activeSessions = getActiveClaudeSDKSessions() as ClaudeSDKSession[];
    for (const session of activeSessions) {
      // Filter by project path if specified
      if (!projectPath || session.projectPath === projectPath) {
        sessions.push({
          id: session.sessionId,
          projectPath: session.projectPath,
          status: session.status as SessionStatus,
          createdAt: session.startTime ? new Date(session.startTime) : new Date(),
          lastActivity: session.startTime ? new Date(session.startTime) : undefined,
          metadata: {
            lastUserInput: session.lastUserInput,
            source: 'active',
          },
        });
      }
    }

    return sessions;
  }

  /**
   * Deletes a session
   * @param sessionId - Session identifier
   * @param options - Additional options
   * @returns True if deleted successfully
   */
  async deleteSession(sessionId: string, _options: SessionOperationOptions = {}): Promise<boolean> {
    // Abort if still active (running, waiting_input, or completed-but-loop-alive)
    // For persistent queries, 'completed' means the turn finished but the loop
    // may still be alive waiting for the next push — abort is safe and idempotent.
    const session = getActiveSession(sessionId);
    if (session && session.status !== 'failed') {
      await this.abortSession(sessionId);
    }

    // Remove from active sessions
    removeSession(sessionId);

    return true;
  }

  /**
   * Sends a message to a session (resume session with new message)
   * @param sessionId - Session identifier
   * @param message - Message content to send
   * @param options - Message options
   * @returns Response data
   */
  async sendMessage(
    sessionId: string,
    message: string,
    options: MessageOptions = {}
  ): Promise<SendMessageResponse> {
    const { projectPath, permissionPolicy, wsWriter, images } = options;

    if (!projectPath) {
      throw new Error('projectPath is required');
    }
    if (!message) {
      throw new Error('message is required');
    }

    // Get existing permission policy if not provided
    let policy = permissionPolicy;
    if (!policy) {
      policy = getSessionPermissionPolicy(sessionId) ?? undefined;
    }

    // Create a writer for updates
    const writer: WebSocketWriter = wsWriter || {
      send: () => {},
      setSessionId: () => {},
      getSessionId: () => sessionId,
    };

    // Build options for resuming the session
    const sdkOptions: ClaudeOptions = {
      cwd: projectPath,
      sessionId,
      permissionPolicy: policy,
      images: Array.isArray(images) ? images : undefined,
    };

    // Start the query (runs asynchronously)
    const queryPromise = queryClaudeSDK(message, sdkOptions, writer);

    return {
      sessionId,
      status: 'message_sent',
      queryPromise,
    };
  }

  /**
   * Gets messages from a session
   * Note: Claude SDK sessions are streamed - this method returns limited info
   * For full message history, use the database directly
   * @param sessionId - Session identifier
   * @param options - Query options
   * @returns Messages with pagination info
   */
  async getMessages(
    sessionId: string,
    _options: MessageQueryOptions = {}
  ): Promise<MessagesResponse> {
    // Claude SDK sessions stream messages in real-time via WebSocket
    // Historical messages would need to be retrieved from the database
    // This is a limitation of the current architecture

    const session = getActiveSession(sessionId);
    if (!session) {
      return {
        messages: [],
        total: 0,
        hasMore: false,
      };
    }

    // Return minimal info about the current session state
    const messages: MessagesResponse['messages'] = [];
    if (session.lastUserInput) {
      messages.push({
        type: 'user',
        timestamp: new Date(session.startTime),
        message: { content: session.lastUserInput },
      });
    }

    return {
      messages,
      total: messages.length,
      hasMore: false,
    };
  }

  /**
   * Checks if the provider is available
   * @returns True if provider is available
   */
  async isAvailable(): Promise<boolean> {
    // Claude provider is always available if the SDK is installed
    // More sophisticated checks could verify API key availability
    try {
      // Try to import the SDK to verify it's available
      await import('@anthropic-ai/claude-agent-sdk');
      return true;
    } catch (err: unknown) {
      log.error(`SDK not available: ${getErrorMessage(err)}`, { err });
      return false;
    }
  }

  /**
   * Gets the status of a specific session
   * @param sessionId - Session identifier
   * @returns Current session status
   */
  async getStatus(sessionId: string): Promise<SessionStatus> {
    const session = getActiveSession(sessionId);
    if (!session) {
      return 'idle';
    }
    return (session.status as SessionStatus) || 'idle';
  }

  /**
   * Aborts a running session
   * @param sessionId - Session identifier
   * @returns True if aborted successfully
   */
  async abortSession(sessionId: string): Promise<boolean> {
    return abortClaudeSDKSession(sessionId);
  }

  /**
   * Resumes a session with a new message
   * This is an alias for sendMessage for semantic clarity
   * @param sessionId - Session identifier
   * @param options - Resume options
   * @returns Resumed session data
   */
  async resumeSession(
    sessionId: string,
    options: ResumeSessionOptions = {}
  ): Promise<ProviderSession> {
    if (!options.message) {
      throw new Error('message is required to resume a Claude session');
    }
    await this.sendMessage(sessionId, options.message, options as MessageOptions);

    // Return the session data
    const session = await this.getSession(sessionId);
    if (!session) {
      throw new Error(`Session ${sessionId} not found after resume`);
    }
    return session;
  }

  /**
   * Sets a summary for a session
   * @param sessionId - Session identifier
   * @param summary - Session summary
   * @returns True if summary was set
   */
  setSessionSummary(sessionId: string, summary: string): boolean {
    return setSessionSummary(sessionId, summary);
  }

  /**
   * Gets all active session IDs
   * @returns Array of active session IDs
   */
  getActiveSessionIds(): string[] {
    return getAllSessions();
  }

  /**
   * Checks if a session is currently active
   * @param sessionId - Session identifier
   * @returns True if session is active
   */
  isSessionActive(sessionId: string): boolean {
    return isClaudeSDKSessionActive(sessionId);
  }
}

export default ClaudeProvider;
