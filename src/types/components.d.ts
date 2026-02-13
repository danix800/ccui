/**
 * Component Prop Type Definitions
 *
 * This file contains TypeScript interfaces for React components in the application.
 * Use these types to ensure consistency and type safety across components.
 *
 * Organization:
 * - Re-exports from shared/models for convenience
 * - Modal Components
 * - UI Components
 * - Layout Components
 * - Sidebar Components
 * - Session/Project Components
 * - Task Components
 * - Utility Components
 */

// ============================================================================
// RE-EXPORTS FROM SHARED MODELS
// ============================================================================
// These types are shared between frontend and backend.
// Import them from shared/models and re-export for convenience.

import type {
  Project as SharedProject,
  Session as SharedSession,
  User as SharedUser,
} from '../../shared/models';

// Re-export with UI-specific extensions
export interface Project extends SharedProject {
  // UI-specific fields
  isFavorite?: boolean;
  isStarred?: boolean;
  isVirtual?: boolean;
  sessions?: Session[];
  cursorSessions?: Session[];
  codexSessions?: Session[];
  tasksEnabled?: boolean;
  sessionMeta?: {
    hasMore: boolean;
    totalCount: number;
    lastFetched?: string;
  };
  taskmaster?: {
    hasTaskmaster: boolean;
    isConfigured: boolean;
  };
  // Legacy fields
  fullPath?: string;
  source?: string;
  // Index signature for compatibility
  [key: string]: unknown;
}

export interface Session extends SharedSession {
  // UI-specific fields
  __provider?: 'claude' | 'cursor' | 'codex';
  __projectName?: string;
  __currentProjectName?: string;
  messageCount?: number;
  // Aliases for backward compatibility
  createdAt?: string;
  lastActivity?: string;
  summary?: string;
  name?: string;
  title?: string;
  // Index signature for compatibility
  [key: string]: unknown;
}

// Re-export User directly (no additional fields needed for now)
export type User = SharedUser;

// UI-specific Message type (different from domain Message)
export interface Message {
  id?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp?: string;
  sessionId?: string;
  toolCalls?: unknown[];
  // UI-specific fields
  type?: string;
  isToolUse?: boolean;
  [key: string]: unknown;
}

/**
 * Task data type with status and metadata
 * This is a UI-specific type for TaskMaster tasks
 */
export interface Task {
  id: number;
  title: string;
  description?: string;
  status: 'todo' | 'in-progress' | 'review' | 'done' | 'deferred' | 'cancelled';
  priority: 'high' | 'medium' | 'low';
  parentId?: number;
  createdAt?: string;
  updatedAt?: string;
  // Additional task fields
  details?: string;
  testStrategy?: string;
  subtasks?: Task[];
  dependencies?: number[];
}

/**
 * ============================================================================
 * MODAL COMPONENTS
 * ============================================================================
 */

/**
 * Generic confirmation modal for various actions
 */
export interface ConfirmationModalProps {
  confirmAction: {
    type: 'discard' | 'delete' | 'commit' | 'pull' | 'publish' | 'push';
    message: string;
  } | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Login modal for CLI authentication (Claude, Cursor, Codex)
 */
export interface LoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  provider?: 'claude' | 'cursor' | 'codex';
  project: {
    name: string;
    path: string;
    [key: string]: unknown;
  };
  onComplete?: (exitCode: number) => void;
  customCommand?: string;
  isAuthenticated?: boolean;
}

/**
 * File overwrite confirmation modal
 */
export interface OverwriteConfirmModalProps {
  show: boolean;
  fileName: string;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Version upgrade modal with changelog and update progress
 */
export interface VersionUpgradeModalProps {
  showVersionModal: boolean;
  setShowVersionModal: (show: boolean) => void;
  currentVersion: string;
  latestVersion: string;
  releaseInfo?: {
    title?: string;
    body?: string;
    htmlUrl?: string;
  };
}

/**
 * Project deletion confirmation modal
 */
export interface DeleteConfirmationModalProps {
  deleteConfirmation: {
    project: {
      name: string;
      displayName?: string;
    };
    sessionCount: number;
  } | null;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * ============================================================================
 * UI COMPONENTS (Shadcn-style components)
 * ============================================================================
 */

/**
 * Button component with multiple variants
 */
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link';
  size?: 'default' | 'sm' | 'lg' | 'icon';
  className?: string;
  disabled?: boolean;
  children?: React.ReactNode;
}

/**
 * Input field component
 */
export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  className?: string;
  type?: string;
}

/**
 * Badge/tag component for displaying labels
 */
export interface BadgeProps {
  variant?: 'default' | 'secondary' | 'destructive' | 'outline';
  className?: string;
  children?: React.ReactNode;
}

/**
 * Tooltip component with positioning
 */
export interface TooltipProps {
  children: React.ReactNode;
  content?: string | React.ReactNode;
  position?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
  delay?: number;
}

/**
 * Progress bar for step-based workflows
 */
export interface ProgressBarProps {
  currentStep: number;
  steps: Array<{
    id: number;
    title: string;
  }>;
}

/**
 * Progress information for loading states
 */
export interface LoadingProgress {
  current: number;
  total: number;
  currentProject?: string;
}

/**
 * ============================================================================
 * LAYOUT & PAGE COMPONENTS
 * ============================================================================
 */

/**
 * Protected route wrapper for authentication
 */
export interface ProtectedRouteProps {
  children: React.ReactNode;
}

/**
 * Error boundary component for error catching
 */
export interface ErrorBoundaryProps {
  children: React.ReactNode;
  showDetails?: boolean;
  onRetry?: () => void;
}

/**
 * Tab navigation component for main content switching
 */
export interface TabNavigationProps {
  activeTab: 'chat' | 'cli' | 'files' | 'git' | 'tasks';
  setActiveTab: (tab: 'chat' | 'cli' | 'files' | 'git' | 'tasks') => void;
  selectedSession: Session | null;
  selectedProject: Project;
  showFloatingTerminal: boolean;
  setShowFloatingTerminal: (show: boolean) => void;
  shouldShowTasksTab: boolean;
  isSplitEnabled: boolean;
  onSplitChange?: (enabled: boolean) => void;
  isMobile: boolean;
  onMenuClick: () => void;
}

/**
 * ============================================================================
 * SIDEBAR COMPONENTS
 * ============================================================================
 */

/**
 * Project item component in sidebar
 */
export interface ProjectItemProps {
  project: Project;
  isExpanded: boolean;
  isSelected: boolean;
  isStarred: boolean;
  isDeleting: boolean;
  editingProject: string | null;
  editingName: string;
  editingSession: string | null;
  editingSessionName: string;
  activeSessions: string[];
  selectedSession: Session | null;
  tasksEnabled: boolean;
  mcpServerStatus: Record<string, boolean>;
  currentTime: Date | number;
  getAllSessions: (projectName: string) => Session[];
  onToggleProject: (projectName: string) => void;
  onProjectSelect: (project: Project) => void;
  onSessionClick: (session: Session, projectName: string) => void;
  onEditingNameChange: (name: string) => void;
  onSaveProjectName: (projectName: string, newName: string) => void;
  onCancelEditing: () => void;
  onToggleStarProject: (projectName: string) => void;
  onDeleteProject: (projectName: string) => void;
  onStartEditing: (projectName: string) => void;
  onContextMenu: (projectName: string, e: React.MouseEvent) => void;
  handleTouchClick: (callback: () => void) => (e: React.TouchEvent) => void;
  onNewSession: (projectName: string) => void;
  loadingSessions: boolean;
  showDeleteSessionConfirmation: (
    projectName: string,
    sessionId: string,
    sessionName: string,
    provider: string
  ) => void;
  initialSessionsLoaded: Record<string, boolean>;
  loadMoreSessions: (projectName: string) => void;
  onEditingSessionNameChange: (name: string) => void;
  onUpdateSessionSummary: (projectName: string, sessionId: string, newSummary: string) => void;
  onStartEditingSession: (session: Session) => void;
  onCancelEditingSession: () => void;
  selectedProject: Project | null;
  isMobile: boolean;
}

/**
 * Session item component in sidebar
 */
export interface SessionItemProps {
  session: Session;
  project: Project;
  sessionData: {
    isCursorSession: boolean;
    isCodexSession: boolean;
    sessionName: string;
    sessionTime: string;
    sessionStatus: 'running' | 'waiting_input' | 'idle';
    hasActiveStatus: boolean;
    messageCount: number;
  };
  selectedSession: Session | null;
  currentTime: Date | number;
  onSessionClick: (session: Session, projectName: string) => void;
  onDeleteSession: (
    projectName: string,
    sessionId: string,
    sessionName: string,
    provider: string
  ) => void;
  handleTouchClick: (callback: () => void) => (e: React.TouchEvent) => void;
  formatTimeAgo: (timestamp: string, currentTime: Date, t: TranslationFunction) => string;
  onProjectSelect: (project: Project) => void;
  t: unknown;
  editingSession: string | null;
  editingSessionName: string;
  onEditingSessionNameChange: (name: string) => void;
  onUpdateSessionSummary: (projectName: string, sessionId: string, name: string) => void;
  onStartEditingSession: (session: Session) => void;
  onCancelEditingSession: () => void;
}

/**
 * ============================================================================
 * SESSION & PROJECT COMPONENTS
 * ============================================================================
 */

/**
 * Session selector dropdown for split view
 */
export interface SessionSelectorProps {
  selectedProject: Project | null;
  selectedSession: Session | null;
  onSessionSelect: (session: Session) => void;
  onNewSession?: () => void;
}

/**
 * Project selector dropdown
 */
export interface ProjectSelectorProps {
  projects: Project[];
  selectedProject: Project | null;
  onProjectSelect: (project: Project) => void;
}

/**
 * ============================================================================
 * TASK COMPONENTS
 * ============================================================================
 */

/**
 * Task header with status and edit controls
 */
export interface TaskHeaderProps {
  task: Task;
  editMode: boolean;
  editedTask: Partial<Task>;
  isSaving: boolean;
  onEdit: (task: Partial<Task>) => void;
  onSave: () => void;
  onCancelEdit: () => void;
  onClose: () => void;
}

/**
 * Subtask list component
 */
export interface SubtaskListProps {
  subtasks: Task[];
}

/**
 * Todo list component for displaying todo items
 */
export interface TodoListProps {
  todos: Array<{
    id?: string;
    content: string;
    status: 'completed' | 'in_progress' | 'pending';
    priority: 'high' | 'medium' | 'low';
  }>;
  isResult?: boolean;
}

/**
 * ============================================================================
 * IMAGE & MEDIA COMPONENTS
 * ============================================================================
 */

/**
 * Image viewer modal with navigation
 */
export interface ImageViewerProps {
  file: {
    name: string;
    path: string;
    projectName: string;
  };
  onClose: () => void;
  onNavigate?: (direction: 'next' | 'prev') => void;
  currentIndex?: number;
  totalImages?: number;
}

/**
 * ============================================================================
 * FORM COMPONENTS
 * ============================================================================
 */

/**
 * Setup/registration form
 */
export type SetupFormProps = Record<string, never>;

/**
 * Login form
 */
export type LoginFormProps = Record<string, never>;

/**
 * ============================================================================
 * STATUS & CONFIGURATION TYPES
 * ============================================================================
 */

/**
 * Session status types (combined from domain and UI contexts)
 */
export type SessionStatus =
  | 'running'
  | 'waiting_input'
  | 'idle'
  | 'pending'
  | 'active'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'error';

/**
 * Task status types
 */
export type TaskStatus = 'todo' | 'in-progress' | 'review' | 'done' | 'deferred' | 'cancelled';

/**
 * Task priority types
 */
export type TaskPriority = 'high' | 'medium' | 'low';

/**
 * Tab type definitions
 */
export type TabName = 'chat' | 'cli' | 'files' | 'git' | 'tasks';

/**
 * Position for tooltips and popovers
 */
export type Position = 'top' | 'bottom' | 'left' | 'right';

/**
 * Button variants
 */
export type ButtonVariant = 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link';

/**
 * Button sizes
 */
export type ButtonSize = 'default' | 'sm' | 'lg' | 'icon';

export type TranslationFunction = (key: string, params?: Record<string, number>) => string;
