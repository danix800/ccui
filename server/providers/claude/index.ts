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

import BaseProvider, {
  type ProviderCapabilities,
  type SessionCreateOptions,
  type SessionQueryOptions,
  type MessageSendOptions,
  type MessageQueryOptions,
  type MessagesResponse
} from '../base-provider.js';
import type { Session } from '../../../types/index.js';

// Import from existing claude-sdk modules
import {
  queryClaudeSDK,
  abortClaudeSDKSession,
  getSession as getActiveSession,
  getAllSessions,
  getActiveClaudeSDKSessions,
  isClaudeSDKSessionActive,
  setSessionSummary,
  scheduleSessionRemoval,
  removeSession,
  getSessionPermissionPolicy
} from '../../claude-sdk/index.js';

/**
 * Configuration for Claude provider
 */
interface ClaudeProviderConfig {
  /** Database instance for persistent storage */
  database?: any;
  /** WebSocket server for real-time communication */
  wsServer?: any;
}

/**
 * Claude provider implementation
 * Wraps existing claude-sdk functionality with a unified provider interface
 */
class ClaudeProvider extends BaseProvider {
  private database: any;
  private wsServer: any;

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
      streaming: true,        // Supports real-time message streaming
      permissions: true,      // Requires permission approval workflow
      mcpTools: true,         // Supports MCP tools
      persistentQueries: true,// Supports persistent query sessions
      configuration: false,   // No separate config (uses claude.ai account)
      readOnly: false         // Can send messages
    };
  }

  /**
   * Creates a new session for a project
   * @param projectPath - Path to the project directory
   * @param options - Session creation options
   * @returns Created session data with requestId
   */
  async createSession(projectPath: string, options: SessionCreateOptions = {}): Promise<Session> {
    const {
      model,
      initialMessage,
      permissionPolicy = { mode: 'manual' },
      sessionId,
      wsWriter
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
    const writer = wsWriter || {
      send: (data: any) => {
        // Capture session ID from session-created event
        if (data.type === 'session-created' && data.sessionId) {
          capturedSessionId = data.sessionId;
        }
      },
      setSessionId: (id: string) => {
        capturedSessionId = id;
      },
      getSessionId: () => capturedSessionId
    };

    // Build options for the SDK
    const sdkOptions = {
      cwd: projectPath,
      projectPath: projectPath,
      sessionId: sessionId,
      resume: !!sessionId,
      model: model,
      permissionPolicy: permissionPolicy,
      toolsSettings: {
        allowedTools: [],
        disallowedTools: [],
        skipPermissions: false
      }
    };

    // Start the query (returns a Promise that completes when the session finishes)
    // We don't await it here as sessions run asynchronously
    const queryPromise = queryClaudeSDK(initialMessage, sdkOptions, writer);

    // Return immediately with tracking info
    return {
      id: capturedSessionId || requestId,
      session_id: capturedSessionId || requestId,
      project_path: projectPath,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      status: 'active' as const,
      metadata: {
        requestId,
        status: 'starting',
        queryPromise // Caller can await this if needed
      }
    };
  }

  /**
   * Gets a session by ID
   * @param sessionId - Session identifier
   * @param options - Additional options
   * @returns Session data or null if not found
   */
  async getSession(sessionId: string, options: SessionQueryOptions = {}): Promise<Session | null> {
    // Get from active sessions (in-memory)
    const activeSession = getActiveSession(sessionId);

    if (activeSession) {
      return {
        id: sessionId,
        session_id: sessionId,
        project_path: activeSession.projectPath,
        created_at: new Date(activeSession.startTime).toISOString(),
        updated_at: new Date(activeSession.startTime).toISOString(),
        status: activeSession.status as any,
        metadata: {
          lastUserInput: activeSession.lastUserInput,
          permissionPolicy: activeSession.permissionPolicy,
          summary: activeSession.summary || null,
          lastActivity: activeSession.startTime ? new Date(activeSession.startTime).toISOString() : null
        }
      };
    }

    // If database is configured, try to get persisted session
    if (this.database && this.database.getSessionMetadata) {
      try {
        const metadata = this.database.getSessionMetadata(sessionId);
        if (metadata) {
          return {
            id: sessionId,
            session_id: sessionId,
            project_path: metadata.project_path,
            created_at: metadata.created_at || new Date().toISOString(),
            updated_at: metadata.updated_at || new Date().toISOString(),
            status: 'completed' as const, // Persisted sessions are not actively running
            metadata: metadata
          };
        }
      } catch (err: any) {
        console.error(`[ClaudeProvider] Error getting session from database: ${err.message}`);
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
  async listSessions(projectPath: string, options: SessionQueryOptions = {}): Promise<Session[]> {
    const sessions: Session[] = [];

    // Get active in-memory sessions
    const activeSessions = getActiveClaudeSDKSessions();
    for (const session of activeSessions) {
      // Filter by project path if specified
      if (!projectPath || session.projectPath === projectPath) {
        sessions.push({
          id: session.sessionId,
          session_id: session.sessionId,
          project_path: session.projectPath,
          created_at: session.startTime ? new Date(session.startTime).toISOString() : new Date().toISOString(),
          updated_at: session.startTime ? new Date(session.startTime).toISOString() : new Date().toISOString(),
          status: session.status as any,
          metadata: {
            lastUserInput: session.lastUserInput,
            source: 'active'
          }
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
  async deleteSession(sessionId: string, options: SessionQueryOptions = {}): Promise<boolean> {
    // First try to abort if running
    const session = getActiveSession(sessionId);
    if (session && (session.status === 'running' || session.status === 'waiting_input')) {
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
  async sendMessage(sessionId: string, message: string, options: MessageSendOptions = {}): Promise<any> {
    const {
      projectPath,
      permissionPolicy,
      wsWriter,
      images
    } = options;

    if (!projectPath) {
      throw new Error('projectPath is required');
    }
    if (!message) {
      throw new Error('message is required');
    }

    // Get existing permission policy if not provided
    let policy = permissionPolicy;
    if (!policy) {
      policy = getSessionPermissionPolicy(sessionId);
    }

    // Create a writer for updates
    const writer = wsWriter || {
      send: () => {},
      setSessionId: () => {},
      getSessionId: () => sessionId
    };

    // Build options for resuming the session
    const sdkOptions = {
      cwd: projectPath,
      projectPath: projectPath,
      sessionId: sessionId,
      resume: true,
      permissionPolicy: policy,
      images: images
    };

    // Start the query (runs asynchronously)
    const queryPromise = queryClaudeSDK(message, sdkOptions, writer);

    return {
      sessionId,
      status: 'message_sent',
      queryPromise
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
  async getMessages(sessionId: string, options: MessageQueryOptions = {}): Promise<MessagesResponse> {
    // Claude SDK sessions stream messages in real-time via WebSocket
    // Historical messages would need to be retrieved from the database
    // This is a limitation of the current architecture

    const session = getActiveSession(sessionId);
    if (!session) {
      return {
        messages: [],
        total: 0,
        hasMore: false
      };
    }

    // Return minimal info about the current session state
    const messages: any[] = [];
    if (session.lastUserInput) {
      messages.push({
        id: `${sessionId}-last-input`,
        session_id: sessionId,
        project_path: session.projectPath || '',
        role: 'user' as const,
        content: session.lastUserInput,
        created_at: new Date(session.startTime).toISOString()
      });
    }

    return {
      messages,
      total: messages.length,
      hasMore: false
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
    } catch (err: any) {
      console.error('[ClaudeProvider] SDK not available:', err.message);
      return false;
    }
  }

  /**
   * Gets the status of a specific session
   * @param sessionId - Session identifier
   * @returns Current session status
   */
  async getStatus(sessionId: string): Promise<string> {
    const session = getActiveSession(sessionId);
    if (!session) {
      return 'idle';
    }
    return session.status || 'idle';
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
  async resumeSession(sessionId: string, options: SessionCreateOptions = {}): Promise<Session> {
    if (!options.initialMessage) {
      throw new Error('initialMessage is required to resume a Claude session');
    }
    const result = await this.sendMessage(sessionId, options.initialMessage, options as MessageSendOptions);

    // Convert result to Session format
    return {
      id: sessionId,
      session_id: sessionId,
      project_path: (options as any).projectPath || '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      status: 'active' as const,
      metadata: result
    };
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