/**
 * Base Provider Interface
 *
 * All AI providers (Claude, Cursor, Codex) must implement these methods.
 * This provides a unified abstraction layer for managing AI sessions
 * regardless of the underlying provider.
 *
 * @module providers/base-provider
 */

/**
 * Provider capabilities that can be optionally supported
 */
export interface ProviderCapabilities {
  streaming: boolean;        // Supports real-time message streaming
  permissions: boolean;      // Requires permission approval workflow
  mcpTools: boolean;         // Supports MCP (Model Context Protocol) tools
  persistentQueries: boolean; // Supports persistent query sessions
  configuration: boolean;    // Has configurable settings
  readOnly: boolean;         // Sessions are read-only (no message sending)
}

/**
 * Session status enumeration
 */
export type SessionStatus = 'idle' | 'running' | 'waiting_input' | 'completed' | 'failed';

/**
 * Session data structure
 */
export interface Session {
  id: string;                 // Unique session identifier
  projectPath: string;        // Project path associated with the session
  status: SessionStatus;      // Current session status
  createdAt: Date;            // Session creation timestamp
  lastActivity?: Date;        // Last activity timestamp
  summary?: string;           // Session summary or title
  messageCount?: number;      // Number of messages in session
  model?: string;             // AI model used
  metadata?: Record<string, any>; // Provider-specific metadata
}

/**
 * Message data structure
 */
export interface Message {
  type: 'user' | 'assistant' | 'tool_use' | 'tool_result' | 'thinking'; // Message type
  timestamp: Date;            // Message timestamp
  message: any;               // Message content
  toolName?: string;          // Tool name for tool_use messages
  toolInput?: string;         // Tool input for tool_use messages
  toolCallId?: string;        // Tool call ID for tool messages
  output?: string;            // Tool output for tool_result messages
}

/**
 * Session creation options
 */
export interface CreateSessionOptions {
  model?: string;             // AI model to use
  initialMessage?: string;    // Initial message to send
  permissionPolicy?: PermissionPolicy; // Permission handling policy
  sessionId?: string;         // Specific session ID (for resuming)
  wsWriter?: WebSocketWriter; // WebSocket writer for real-time updates
}

/**
 * Permission policy interface
 */
export interface PermissionPolicy {
  mode: 'auto_safe' | 'manual' | 'bypass_all';
  [key: string]: any;
}

/**
 * WebSocket writer interface
 */
export interface WebSocketWriter {
  send: (data: any) => void;
  setSessionId: (id: string) => void;
  getSessionId: () => string | null;
}

/**
 * Session query options
 */
export interface SessionQueryOptions {
  limit?: number;             // Maximum number of sessions to return
  offset?: number;            // Number of sessions to skip
}

/**
 * Session operation options
 */
export interface SessionOperationOptions {
  projectPath?: string;       // Project path (required for some providers)
}

/**
 * Message sending options
 */
export interface MessageOptions {
  images?: Record<string, any>;     // Image attachments
  permissionPolicy?: PermissionPolicy; // Permission handling for this message
  projectPath?: string;       // Project path
  wsWriter?: WebSocketWriter; // WebSocket writer
}

/**
 * Message query options
 */
export interface MessageQueryOptions {
  limit?: number;             // Maximum number of messages to return
  offset?: number;            // Number of messages to skip
  projectPath?: string;       // Project path (required for some providers)
}

/**
 * Messages response
 */
export interface MessagesResponse {
  messages: Message[];
  total: number;
  hasMore: boolean;
  tokenUsage?: any;           // Optional token usage information
}

/**
 * Session creation response
 */
export interface CreateSessionResponse {
  requestId?: string;         // Request ID for tracking async creation
  sessionId?: string | null;  // Session ID (may be null during async creation)
  projectPath: string;        // Project path
  status: string;             // Current status
  queryPromise?: Promise<any>; // Promise for async operations
}

/**
 * Message sending response
 */
export interface SendMessageResponse {
  sessionId: string;
  status: string;
  queryPromise?: Promise<any>; // Promise for async operations
}

/**
 * Resume session options
 */
export interface ResumeSessionOptions {
  message?: string;           // Message to send when resuming
  [key: string]: any;         // Additional provider-specific options
}

/**
 * Base Provider class that defines the interface all providers must implement.
 * Providers should extend this class and implement the abstract methods.
 */
export abstract class BaseProvider {
  public name: string;
  protected config: Record<string, any>;

  /**
   * Creates a new provider instance
   * @param config - Provider configuration options
   */
  constructor(config: Record<string, any> = {}) {
    if (this.constructor === BaseProvider) {
      throw new Error('BaseProvider is abstract and cannot be instantiated directly');
    }
    this.name = 'base';
    this.config = config;
  }

  // ========================================
  // Session Lifecycle Methods
  // ========================================

  /**
   * Creates a new session for a project
   * @param projectPath - Path to the project directory
   * @param options - Session creation options
   * @returns Created session data
   * @throws If session creation fails
   */
  abstract createSession(projectPath: string, options?: CreateSessionOptions): Promise<CreateSessionResponse>;

  /**
   * Gets a session by ID
   * @param sessionId - Session identifier
   * @param options - Additional options
   * @returns Session data or null if not found
   */
  abstract getSession(sessionId: string, options?: SessionOperationOptions): Promise<Session | null>;

  /**
   * Lists all sessions for a project
   * @param projectPath - Path to the project directory
   * @param options - Query options
   * @returns Array of sessions
   */
  abstract listSessions(projectPath: string, options?: SessionQueryOptions): Promise<Session[]>;

  /**
   * Deletes a session
   * @param sessionId - Session identifier
   * @param options - Additional options
   * @returns True if deleted successfully
   * @throws If deletion fails
   */
  abstract deleteSession(sessionId: string, options?: SessionOperationOptions): Promise<boolean>;

  // ========================================
  // Messaging Methods
  // ========================================

  /**
   * Sends a message to a session
   * @param sessionId - Session identifier
   * @param message - Message content to send
   * @param options - Message options
   * @returns Response data or stream
   * @throws If message sending fails or not supported
   */
  abstract sendMessage(sessionId: string, message: string, options?: MessageOptions): Promise<SendMessageResponse>;

  /**
   * Gets messages from a session
   * @param sessionId - Session identifier
   * @param options - Query options
   * @returns Messages with pagination info
   */
  abstract getMessages(sessionId: string, options?: MessageQueryOptions): Promise<MessagesResponse>;

  // ========================================
  // Status Methods
  // ========================================

  /**
   * Checks if the provider is available and properly configured
   * @returns True if provider is available
   */
  abstract isAvailable(): Promise<boolean>;

  /**
   * Gets the status of a specific session
   * @param sessionId - Session identifier
   * @returns Current session status
   */
  abstract getStatus(sessionId: string): Promise<SessionStatus>;

  // ========================================
  // Provider Information Methods
  // ========================================

  /**
   * Gets the capabilities supported by this provider
   * @returns Object describing supported features
   */
  getCapabilities(): ProviderCapabilities {
    return {
      streaming: false,
      permissions: false,
      mcpTools: false,
      persistentQueries: false,
      configuration: false,
      readOnly: false
    };
  }

  /**
   * Gets the provider name
   * @returns Provider name
   */
  getName(): string {
    return this.name;
  }

  /**
   * Gets provider-specific configuration
   * @returns Provider configuration
   */
  getConfig(): Record<string, any> {
    return { ...this.config };
  }

  // ========================================
  // Optional Session Control Methods
  // ========================================

  /**
   * Aborts a running session
   * @param sessionId - Session identifier
   * @returns True if aborted successfully
   * @throws If abort fails or not supported
   */
  async abortSession(sessionId: string): Promise<boolean> {
    throw new Error(`${this.name}: abortSession not supported`);
  }

  /**
   * Resumes a paused or completed session
   * @param sessionId - Session identifier
   * @param options - Resume options
   * @returns Resumed session data
   * @throws If resume fails or not supported
   */
  async resumeSession(sessionId: string, options?: ResumeSessionOptions): Promise<Session> {
    throw new Error(`${this.name}: resumeSession not supported`);
  }
}

export default BaseProvider;