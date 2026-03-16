/**
 * View Model Types for UI Components
 *
 * These types represent UI-specific transformations of domain models.
 * View models should only contain data and formatting needed by the UI,
 * avoiding business logic which belongs in domain models.
 */

// ============================================================================
// Chat View Models
// ============================================================================

/**
 * Chat message as displayed in the UI
 */
export interface ChatMessageVM {
  id: string;
  type: 'user' | 'assistant' | 'error' | 'system';
  content: string;
  timestamp: string; // ISO string for display
  displayTime?: string; // Formatted time (e.g., "2:30 PM")
  isStreaming?: boolean;
  isThinking?: boolean;

  // Tool use specific fields
  isToolUse?: boolean;
  toolName?: string;
  toolDisplayName?: string; // Human-readable tool name
  toolInput?: string; // JSON string for display
  toolResult?: string | { content: string; isError: boolean; toolUseResult?: unknown } | null;
  toolId?: string;

  // UI state
  isExpanded?: boolean;
  isHighlighted?: boolean;
  exitCode?: number;
}

/**
 * Session as displayed in the sidebar
 */
export interface SessionVM {
  id: string;
  displayId: string; // May be truncated or formatted
  projectId: string;
  projectName: string;

  // Display properties
  title?: string; // Custom title or generated from first message
  subtitle?: string; // E.g., "2 hours ago" or "Active"
  icon?: string; // Icon identifier

  // Status
  status: 'active' | 'processing' | 'idle' | 'error';
  lastActivity: string; // ISO string
  displayLastActivity?: string; // E.g., "2 hours ago"

  // Metadata
  provider: 'claude' | 'cursor' | 'codex';
  messageCount?: number;
  hasUnsavedChanges?: boolean;

  // UI state
  isSelected?: boolean;
  isPinned?: boolean;
  isExpanded?: boolean;
}

/**
 * Project as displayed in the sidebar
 */
export interface ProjectVM {
  id: string;
  name: string;
  displayName?: string; // May include emoji or formatting
  path: string;
  relativePath?: string; // Shortened path for display

  // Organization
  category?: 'recent' | 'favorite' | 'archived' | 'ai-master';
  sortOrder?: number;

  // Metadata
  sessionCount: number;
  activeSessions?: number;
  lastAccessed?: string; // ISO string
  displayLastAccessed?: string; // E.g., "Yesterday"

  // UI state
  isExpanded?: boolean;
  isSelected?: boolean;
  isStarred?: boolean;
  hasNotification?: boolean;
}

// ============================================================================
// Settings View Models
// ============================================================================

/**
 * Settings section for display
 */
export interface SettingsSectionVM {
  id: string;
  title: string;
  description?: string;
  icon?: string;
  settings: SettingItemVM[];
  isExpanded?: boolean;
  isEnabled?: boolean;
}

/**
 * Individual setting item
 */
export interface SettingItemVM {
  key: string;
  label: string;
  description?: string;
  type: 'toggle' | 'select' | 'text' | 'number' | 'color';
  value: unknown;
  defaultValue?: unknown;
  options?: Array<{ value: string; label: string }>;
  validation?: {
    min?: number;
    max?: number;
    pattern?: string;
    required?: boolean;
  };
  isModified?: boolean;
  isDisabled?: boolean;
}

// ============================================================================
// Permission View Models
// ============================================================================

/**
 * Permission request for UI display
 */
export interface PermissionRequestVM {
  id: string;
  sessionId?: string;
  sessionDisplayName?: string;

  // Tool info
  toolName: string;
  toolDisplayName: string;
  toolDescription?: string;
  toolIcon?: string;

  // Request details
  action: string; // E.g., "Read file", "Execute command"
  target?: string; // E.g., file path, command
  details?: Record<string, string>; // Key-value pairs for display

  // Status
  status: 'pending' | 'approved' | 'denied' | 'timeout';
  requestTime: string; // ISO string
  displayRequestTime: string; // E.g., "5 seconds ago"
  responseTime?: string;

  // UI
  urgency?: 'low' | 'normal' | 'high';
  allowBulkAction?: boolean;
}

// ============================================================================
// Transformation Functions
// ============================================================================

/**
 * Transform domain chat message to view model
 */
export function toChatMessageVM(_message: unknown): ChatMessageVM {
  // Implementation would transform domain message to VM
  // This is a placeholder - actual implementation depends on domain types
  throw new Error('Not implemented - placeholder for transformation logic');
}

/**
 * Transform domain session to view model
 */
export function toSessionVM(_session: unknown): SessionVM {
  // Implementation would transform domain session to VM
  throw new Error('Not implemented - placeholder for transformation logic');
}

/**
 * Transform domain project to view model
 */
export function toProjectVM(_project: unknown): ProjectVM {
  // Implementation would transform domain project to VM
  throw new Error('Not implemented - placeholder for transformation logic');
}

// ============================================================================
// Utility Types
// ============================================================================

/**
 * Pagination info for lists
 */
export interface PaginationVM {
  currentPage: number;
  totalPages: number;
  pageSize: number;
  totalItems: number;
  hasNext: boolean;
  hasPrev: boolean;
}

/**
 * Filter state for lists
 */
export interface FilterVM {
  searchTerm?: string;
  categories?: string[];
  dateRange?: {
    start: string;
    end: string;
  };
  status?: string[];
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}
