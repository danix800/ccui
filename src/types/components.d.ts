/**
 * Component Prop Type Definitions
 *
 * This file contains TypeScript interfaces for React components in the application.
 * Use these types to ensure consistency and type safety across components.
 *
 * Organization:
 * - Modal Components
 * - UI Components
 * - Layout Components
 * - Sidebar Components
 * - Session/Project Components
 * - Task Components
 * - Utility Components
 */

// ============================================================================
// SHARED VIEW-MODEL TYPES (IMPORT ONLY)
// ============================================================================

import type { UnknownRecord } from './unknown-record';
import type { TFunction } from '../utils/sidebarUtils';
import type { ProjectViewModel, SessionListItem } from '@shared/models';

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
    extra?: UnknownRecord;
  } & UnknownRecord;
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
  selectedSession: SessionListItem | null;
  selectedProject: ProjectViewModel;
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
  project: ProjectViewModel;
  isExpanded: boolean;
  isSelected: boolean;
  isStarred: boolean;
  isDeleting: boolean;
  editingProject: string | null;
  editingName: string;
  editingSession: string | null;
  editingSessionName: string;
  activeSessions: string[];
  selectedSession: SessionListItem | null;
  tasksEnabled: boolean;
  mcpServerStatus: Record<string, boolean>;
  currentTime: Date | number;
  getAllSessions: (projectName: string) => SessionListItem[];
  onToggleProject: (projectName: string) => void;
  onProjectSelect: (project: ProjectViewModel) => void;
  onSessionClick: (session: SessionListItem, projectName: string) => void;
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
  onStartEditingSession: (session: SessionListItem) => void;
  onCancelEditingSession: () => void;
  selectedProject: ProjectViewModel | null;
  isMobile: boolean;
}

/**
 * Session item component in sidebar
 */
export interface SessionItemProps {
  session: SessionListItem;
  project: ProjectViewModel;
  sessionData: {
    isCursorSession: boolean;
    isCodexSession: boolean;
    sessionName: string;
    sessionTime: string;
    sessionStatus: 'running' | 'waiting_input' | 'idle';
    hasActiveStatus: boolean;
    messageCount: number;
  };
  selectedSession: SessionListItem | null;
  currentTime: Date | number;
  onSessionClick: (session: SessionListItem, projectName: string) => void;
  onDeleteSession: (
    projectName: string,
    sessionId: string,
    sessionName: string,
    provider: string
  ) => void;
  handleTouchClick: (callback: () => void) => (e: React.TouchEvent) => void;
  formatTimeAgo: (timestamp: string, currentTime: Date, t: TFunction) => string;
  onProjectSelect: (project: ProjectViewModel) => void;
  t: unknown;
  editingSession: string | null;
  editingSessionName: string;
  onEditingSessionNameChange: (name: string) => void;
  onUpdateSessionSummary: (projectName: string, sessionId: string, name: string) => void;
  onStartEditingSession: (session: SessionListItem) => void;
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
  selectedProject: ProjectViewModel | null;
  selectedSession: SessionListItem | null;
  onSessionSelect: (session: SessionListItem) => void;
  onNewSession?: () => void;
}

/**
 * Project selector dropdown
 */
export interface ProjectSelectorProps {
  projects: ProjectViewModel[];
  selectedProject: ProjectViewModel | null;
  onProjectSelect: (project: ProjectViewModel) => void;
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
// export type SessionStatus =
//   | 'running'
//   | 'waiting_input'
//   | 'idle'
//   | 'pending'
//   | 'active'
//   | 'paused'
//   | 'completed'
//   | 'failed'
//   | 'cancelled'
//   | 'error';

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
