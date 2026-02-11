/**
 * Core Domain Types for Claude Code UI
 *
 * This file defines the key data structures used across the application:
 * - Session: Claude Code session management
 * - Project: Project/workspace data
 * - Message: Chat and master messages
 * - ToolCall: Tool invocations
 * - Task: Orchestration and execution
 * - Enums: Status and state values
 */

// ============================================================================
// CORE ENUMS
// ============================================================================

/**
 * Session status values
 */
export enum SessionStatus {
  PENDING = 'pending',
  ACTIVE = 'active',
  PAUSED = 'paused',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

/**
 * Message status values for routing/tracking
 */
export enum MessageStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  HANDLED = 'handled',
  DISMISSED = 'dismissed',
}

/**
 * Message role in conversation
 */
export enum MessageRole {
  USER = 'user',
  ASSISTANT = 'assistant',
  SYSTEM = 'system',
}

/**
 * Priority levels for tasks and messages
 */
export enum Priority {
  LOW = 'low',
  NORMAL = 'normal',
  HIGH = 'high',
  URGENT = 'urgent',
}

/**
 * Task execution status
 */
export enum TaskStatus {
  PENDING = 'pending',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

/**
 * Index status for message indexing
 */
export enum IndexStatus {
  PENDING = 'pending',
  INDEXING = 'indexing',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

/**
 * Message types for master messages
 */
export enum MasterMessageType {
  ISSUE_FOUND = 'issue_found',
  HELP_NEEDED = 'help_needed',
  TASK_COMPLETED = 'task_completed',
  STATUS_UPDATE = 'status_update',
  ERROR_REPORT = 'error_report',
  REQUEST = 'request',
}

/**
 * Permission policy modes
 */
export enum PermissionMode {
  STRICT = 'strict',
  NORMAL = 'normal',
  BYPASS_ALL = 'bypass_all',
}

// ============================================================================
// SESSION
// ============================================================================

/**
 * Session metadata stored in database
 * Persists across memory restarts, allows recovery of session settings
 */
export interface SessionMetadata {
  /** Claude Code session ID */
  session_id: string;
  /** Project path for this session */
  project_path: string;
  /** Permission policy (e.g., {"mode":"bypass_all"}) */
  permission_policy?: PermissionPolicy | null;
  /** AI model used for this session */
  model?: string | null;
  /** When metadata was created */
  created_at: string;
  /** When metadata was last updated */
  updated_at: string;
}

/**
 * Permission policy configuration
 */
export interface PermissionPolicy {
  mode: PermissionMode | string;
  [key: string]: any;
}

/**
 * Session request/response for API
 */
export interface Session extends SessionMetadata {
  status?: SessionStatus;
  messageCount?: number;
}

// ============================================================================
// PROJECT
// ============================================================================

/**
 * Project workspace configuration
 */
export interface Project {
  /** Unique project identifier */
  id: string;
  /** Display name of the project */
  name: string;
  /** Full path to project directory */
  path: string;
  /** Type of workspace (local, git, etc.) */
  type: string;
  /** When project was created */
  created_at: string;
  /** When project was last accessed */
  last_accessed?: string;
  /** Number of sessions for this project */
  session_count?: number;
  /** Project metadata */
  metadata?: Record<string, any>;
}

/**
 * Minimal project info for listings
 */
export interface ProjectInfo {
  id: string;
  name: string;
  path: string;
  type: string;
}

// ============================================================================
// MESSAGES
// ============================================================================

/**
 * Content block in a message (for structured content with multiple types)
 */
export interface ContentBlock {
  type: 'text' | 'tool_use' | 'tool_result' | 'image' | 'document';
  text?: string;
  tool_use_id?: string;
  content?: string;
  id?: string;
  name?: string;
  input?: Record<string, any>;
  /** Error flag for tool_result blocks */
  is_error?: boolean;
  /** Image source for image blocks */
  source?: {
    type?: string;
    media_type?: string;
    data?: string;
    [key: string]: unknown;
  };
}

/**
 * Tool call made by assistant in message
 */
export interface ToolCall {
  id: string;
  type: 'tool_use';
  name: string;
  input: Record<string, any>;
  result?: string | null;
  isError?: boolean;
}

/**
 * Regular chat message (indexed and searchable)
 */
export interface Message {
  /** Unique message identifier */
  id: string;
  /** Session this message belongs to */
  session_id: string;
  /** Project path context */
  project_path: string;
  /** Message role */
  role: MessageRole | string;
  /** Message content (text or structured) */
  content: string | ContentBlock[];
  /** Tool calls made by assistant (if any) */
  tool_calls?: ToolCall[] | null;
  /** When message was created */
  created_at: string;
  /** When message was indexed */
  indexed_at?: string;
}

/**
 * Indexed message in database (for full-text search)
 */
export interface IndexedMessage extends Message {
  /** Database row ID */
  id?: number;
  /** Search snippet (context around match) */
  snippet?: string;
  /** FTS search rank score */
  rank?: number;
}

/**
 * Master message for cross-session coordination
 * Allows child sessions to report issues/requests to AI Master
 */
export interface MasterMessage {
  /** Message ID */
  id?: number;
  /** Source session ID */
  from_session_id: string;
  /** Source project path */
  from_project_path: string;
  /** Message type */
  type: MasterMessageType | string;
  /** Priority level */
  priority: Priority | string;
  /** Brief summary */
  summary: string;
  /** Detailed information (JSON) */
  details?: Record<string, any> | null;
  /** Suggested target worktree/session */
  suggested_target?: string | null;
  /** Current status */
  status: MessageStatus | string;
  /** Handler session ID (AI Master) */
  handled_by?: string | null;
  /** When handled */
  handled_at?: string | null;
  /** Response/notes from handler */
  response?: string | null;
  /** When created */
  created_at: string;
}

/**
 * Search results from message index
 */
export interface SearchResult {
  results: IndexedMessage[];
  total: number;
  limit: number;
  offset: number;
  message?: string;
}

/**
 * Search options for querying messages
 */
export interface SearchOptions {
  projectPath?: string;
  sessionId?: string;
  role?: MessageRole | string;
  limit?: number;
  offset?: number;
}

// ============================================================================
// ORCHESTRATION & TASKS
// ============================================================================

/**
 * Orchestration task for AI Master task tracking
 * Allows decomposition and parallel execution of complex tasks
 */
export interface OrchestrationTask {
  /** Task ID (UUID) */
  id: string;
  /** Parent task ID (for subtasks) */
  parent_id?: string | null;
  /** Task title */
  title: string;
  /** Detailed description */
  description?: string | null;
  /** Current execution status */
  status: TaskStatus | string;
  /** Task priority */
  priority: Priority | string;
  /** Session executing this task */
  assigned_session_id?: string | null;
  /** Project path for execution */
  assigned_project_path?: string | null;
  /** Execution phase (for parallel planning) */
  phase: number;
  /** JSON array of task IDs this depends on */
  depends_on?: string[] | null;
  /** Task result/output (JSON) */
  result?: Record<string, any> | null;
  /** Error message if failed */
  error?: string | null;
  /** When created */
  created_at: string;
  /** When execution started */
  started_at?: string | null;
  /** When execution completed */
  completed_at?: string | null;
}

/**
 * Task request/response for API
 */
export interface TaskRequest {
  id: string;
  title: string;
  description?: string;
  parentId?: string;
  priority?: Priority | string;
  phase?: number;
  dependsOn?: string[];
  assignedProjectPath?: string;
}

/**
 * Task list response with pagination
 */
export interface TaskListResponse {
  tasks: OrchestrationTask[];
  total: number;
  limit: number;
  offset: number;
}

// ============================================================================
// DATABASE & INDEXING
// ============================================================================

/**
 * Message indexing status tracking
 */
export interface IndexStatus {
  /** Project path */
  project_path: string;
  /** Session ID */
  session_id: string;
  /** Last indexed timestamp */
  last_indexed_at?: string | null;
  /** Last processed message ID */
  last_message_id?: string | null;
  /** Total messages indexed */
  message_count: number;
  /** Current status */
  status: IndexStatus | string;
  /** Error message if failed */
  error?: string | null;
}

/**
 * Indexing statistics
 */
export interface IndexStatistics {
  totalMessages: number;
  totalSessions: number;
  totalProjects: number;
  indexingStatus: Array<{
    status: string;
    count: number;
  }>;
}

/**
 * Message statistics
 */
export interface MessageStatistics {
  byStatus?: Array<{
    status: string;
    count: number;
  }>;
  pendingByPriority?: Array<{
    priority: string;
    count: number;
  }>;
}

/**
 * Orchestration statistics
 */
export interface OrchestrationStatistics {
  byStatus?: Array<{
    status: string;
    count: number;
  }>;
  byPhase?: Array<{
    phase: number;
    count: number;
  }>;
  pendingByPriority?: Array<{
    priority: string;
    count: number;
  }>;
}

// ============================================================================
// USER & AUTHENTICATION
// ============================================================================

/**
 * User account information
 */
export interface User {
  /** User ID */
  id: number;
  /** Username */
  username: string;
  /** Password hash (server-side only) */
  password_hash?: string;
  /** Account creation date */
  created_at: string;
  /** Last login timestamp */
  last_login?: string | null;
  /** Whether account is active */
  is_active: boolean;
  /** Git author name */
  git_name?: string | null;
  /** Git author email */
  git_email?: string | null;
  /** Whether user completed onboarding */
  has_completed_onboarding: boolean;
}

/**
 * API key for external access
 */
export interface APIKey {
  id: number;
  user_id: number;
  key_name: string;
  api_key: string;
  created_at: string;
  last_used?: string | null;
  is_active: boolean;
}

/**
 * User credentials for external services
 */
export interface UserCredential {
  id: number;
  user_id: number;
  credential_name: string;
  credential_type: string;
  credential_value: string;
  description?: string | null;
  created_at: string;
  is_active: boolean;
}

// ============================================================================
// API RESPONSE TYPES
// ============================================================================

/**
 * Standard API response wrapper
 */
export interface APIResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  [key: string]: any;
}

/**
 * Paginated API response
 */
export interface PaginatedResponse<T> {
  success: boolean;
  data: T[];
  total: number;
  limit: number;
  offset: number;
  error?: string;
}

/**
 * Task Master installation status
 */
export interface TaskMasterStatus {
  installation: {
    isInstalled: boolean;
    reason?: string;
  };
  mcpServer: {
    hasMCPServer: boolean;
    reason?: string;
  };
  isReady: boolean;
}

// ============================================================================
// HELPER TYPES
// ============================================================================

/**
 * Query filter options
 */
export interface FilterOptions {
  [key: string]: any;
}

/**
 * Pagination options
 */
export interface PaginationOptions {
  limit?: number;
  offset?: number;
}

/**
 * Common query options (filter + pagination)
 */
export interface QueryOptions extends FilterOptions, PaginationOptions {}

/**
 * Result object for operations
 */
export interface OperationResult<T = any> {
  success: boolean;
  data?: T;
  error?: string | Error;
  changes?: number;
}

/**
 * Async operation state for React components
 */
export interface AsyncState<T> {
  data: T | null;
  loading: boolean;
  error: Error | null;
}
