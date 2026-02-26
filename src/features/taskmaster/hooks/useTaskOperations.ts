/**
 * Task-related hooks consolidation
 * Contains: useTaskState, useTaskFiltering, useTaskMasterSetup, useTaskMasterWebSocket
 */

import { useState, useEffect, useMemo, useCallback } from 'react';

import { api } from '../../../utils/api';
import { useTaskMaster } from '../contexts/useTaskMaster';
import { useTasksSettings } from '../contexts/useTasksSettings';

import type { ProjectViewModel as Project } from '../../../../shared/models';

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

/**
 * TaskMaster task structure
 */
export interface Task {
  id: string;
  title: string;
  description?: string;
  status: TaskMasterTaskStatus;
  priority?: TaskMasterPriority;
  dependencies?: string[];
  createdAt?: string;
  updatedAt?: string;
  assignedTo?: string;
  tags?: string[];
  metadata?: Record<string, any>;
}

/**
 * TaskMaster task status
 */
export type TaskMasterTaskStatus =
  | 'pending'
  | 'in-progress'
  | 'done'
  | 'blocked'
  | 'deferred'
  | 'cancelled';

/**
 * TaskMaster priority levels
 */
export type TaskMasterPriority = 'low' | 'medium' | 'high';

/**
 * PRD (Product Requirements Document) file structure
 */
export interface PRDFile {
  name: string;
  path: string;
  content?: string;
  lastModified?: string;
  size?: number;
}

/**
 * Kanban column configuration
 */
export interface KanbanColumn {
  id: string;
  title: string;
  status: TaskMasterTaskStatus;
  color: string;
  headerColor: string;
  tasks: Task[];
}

/**
 * Sort field options
 */
export type SortField = 'id' | 'title' | 'status' | 'priority' | 'updated';

/**
 * Sort order
 */
export type SortOrder = 'asc' | 'desc';

/**
 * View mode for tasks display
 */
export type ViewMode = 'kanban' | 'list' | 'table' | 'calendar' | 'grid';

/**
 * Setup wizard data
 */
export interface SetupData {
  projectRoot: string;
  initGit: boolean;
  storeTasksInGit: boolean;
  addAliases: boolean;
  skipInstall: boolean;
  rules: string[];
  mcpConfigured: boolean;
  prdContent: string;
}

/**
 * TaskMaster context type (temporary until context is migrated to TypeScript)
 */
interface TaskMasterContextType {
  tasks: Task[];
  currentProject: Project | null;
  refreshTasks?: () => void;
  setCurrentProject?: (project: Project | null) => void;
  projectTaskMaster?: any;
  mcpServerStatus?: any;
  isLoading?: boolean;
  isLoadingTasks?: boolean;
  error?: any;
}

/**
 * TasksSettings context type (temporary until context is migrated to TypeScript)
 */
interface TasksSettingsContextType {
  tasksEnabled: boolean;
  isTaskMasterInstalled: boolean | null;
  isTaskMasterReady: boolean | null;
  installationStatus?: any;
  isCheckingInstallation?: boolean;
}

/**
 * Return type for useTaskState hook
 */
export interface UseTaskStateReturn {
  // State
  selectedTask: Task | null;
  showTaskDetail: boolean;
  showPRDEditor: boolean;
  selectedPRD: PRDFile | null;
  existingPRDs: PRDFile[];
  prdNotification: string | null;

  // Context values
  tasks: Task[];
  currentProject: Project | null;
  refreshTasks: (() => void) | undefined;
  setCurrentProject: ((project: Project | null) => void) | undefined;
  shouldShowTasksTab: boolean;
  tasksEnabled: boolean;
  isTaskMasterInstalled: boolean | null;
  isTaskMasterReady: boolean | null;

  // Handlers
  handleTaskClick: (task: Task | { id: string }) => void;
  handleTaskDetailClose: () => void;
  handleTaskStatusChange: (taskId: string, newStatus: TaskMasterTaskStatus) => void;
  handleShowPRDEditor: (prd?: PRDFile | null) => void;
  handleRefreshPRDs: (showNotification?: boolean) => Promise<void>;
  handlePRDSave: () => Promise<void>;
  handleClosePRDEditor: () => void;
}

/**
 * Return type for useTaskFiltering hook
 */
export interface UseTaskFilteringReturn {
  // State
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  statusFilter: TaskMasterTaskStatus | 'all';
  setStatusFilter: (status: TaskMasterTaskStatus | 'all') => void;
  priorityFilter: TaskMasterPriority | 'all';
  setPriorityFilter: (priority: TaskMasterPriority | 'all') => void;
  sortBy: SortField;
  setSortBy: (field: SortField) => void;
  sortOrder: SortOrder;
  setSortOrder: (order: SortOrder) => void;
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  showFilters: boolean;
  setShowFilters: (show: boolean) => void;

  // Computed values
  statuses: TaskMasterTaskStatus[];
  priorities: TaskMasterPriority[];
  filteredAndSortedTasks: Task[];
  kanbanColumns: KanbanColumn[];

  // Actions
  handleSortChange: (newSortBy: SortField) => void;
  clearFilters: () => void;
}

/**
 * Return type for useTaskMasterSetup hook
 */
export interface UseTaskMasterSetupReturn {
  currentStep: number;
  totalSteps: number;
  loading: boolean;
  error: string | null;
  setupData: SetupData;
  setSetupData: React.Dispatch<React.SetStateAction<SetupData>>;
  handleNext: () => Promise<void>;
  handlePrevious: () => void;
}

// ============================================================================
// HOOKS IMPLEMENTATION
// ============================================================================

/**
 * useTaskState - Custom hook for TaskMaster state management
 */
export function useTaskState(): UseTaskStateReturn {
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [showTaskDetail, setShowTaskDetail] = useState<boolean>(false);

  // PRD Editor state
  const [showPRDEditor, setShowPRDEditor] = useState<boolean>(false);
  const [selectedPRD, setSelectedPRD] = useState<PRDFile | null>(null);
  const [existingPRDs, setExistingPRDs] = useState<PRDFile[]>([]);
  const [prdNotification, setPRDNotification] = useState<string | null>(null);

  // TaskMaster context
  const { tasks, currentProject, refreshTasks, setCurrentProject } =
    useTaskMaster() as TaskMasterContextType;
  const { tasksEnabled, isTaskMasterInstalled, isTaskMasterReady } =
    useTasksSettings() as TasksSettingsContextType;

  // Only show tasks tab if TaskMaster is installed and enabled
  const shouldShowTasksTab = tasksEnabled && !!isTaskMasterInstalled;

  // Load existing PRDs when current project changes
  useEffect(() => {
    const loadExistingPRDs = async () => {
      if (!currentProject?.name) {
        setExistingPRDs([]);
        return;
      }

      try {
        const response = await api.get(
          `/taskmaster/prd/${encodeURIComponent(currentProject.name)}`
        );
        if (response.ok) {
          const data = await response.json();
          setExistingPRDs(data.prdFiles || []);
        } else {
          setExistingPRDs([]);
        }
      } catch (error) {
        console.error('Failed to load existing PRDs:', error);
        setExistingPRDs([]);
      }
    };

    loadExistingPRDs();
  }, [currentProject?.name]);

  const handleTaskClick = (task: Task | { id: string }) => {
    // If task is just an ID (from dependency click), find the full task object
    if (typeof task === 'object' && task.id && !('title' in task)) {
      const fullTask = tasks?.find((t) => t.id === task.id);
      if (fullTask) {
        setSelectedTask(fullTask);
        setShowTaskDetail(true);
      }
    } else {
      setSelectedTask(task as Task);
      setShowTaskDetail(true);
    }
  };

  const handleTaskDetailClose = () => {
    setShowTaskDetail(false);
    setSelectedTask(null);
  };

  const handleTaskStatusChange = (taskId: string, newStatus: TaskMasterTaskStatus) => {
    // This would integrate with TaskMaster API to update task status
    console.log('Update task status:', taskId, newStatus);
    refreshTasks?.();
  };

  const handleShowPRDEditor = (prd: PRDFile | null = null) => {
    setSelectedPRD(prd);
    setShowPRDEditor(true);
  };

  const handleRefreshPRDs = async (showNotification: boolean = false) => {
    // Reload existing PRDs
    if (currentProject?.name) {
      try {
        const response = await api.get(
          `/taskmaster/prd/${encodeURIComponent(currentProject.name)}`
        );
        if (response.ok) {
          const data = await response.json();
          setExistingPRDs(data.prdFiles || []);
          if (showNotification) {
            setPRDNotification('PRD saved successfully!');
            setTimeout(() => setPRDNotification(null), 3000);
          }
        }
      } catch (error) {
        console.error('Failed to refresh PRDs:', error);
      }
    }
  };

  const handlePRDSave = async () => {
    setShowPRDEditor(false);
    setSelectedPRD(null);

    // Reload existing PRDs with notification
    try {
      const response = await api.get(`/taskmaster/prd/${encodeURIComponent(currentProject!.name)}`);
      if (response.ok) {
        const data = await response.json();
        setExistingPRDs(data.prdFiles || []);
        setPRDNotification('PRD saved successfully!');
        setTimeout(() => setPRDNotification(null), 3000);
      }
    } catch (error) {
      console.error('Failed to refresh PRDs:', error);
    }

    refreshTasks?.();
  };

  const handleClosePRDEditor = () => {
    setShowPRDEditor(false);
    setSelectedPRD(null);
  };

  return {
    // State
    selectedTask,
    showTaskDetail,
    showPRDEditor,
    selectedPRD,
    existingPRDs,
    prdNotification,

    // Context values
    tasks,
    currentProject,
    refreshTasks,
    setCurrentProject,
    shouldShowTasksTab,
    tasksEnabled,
    isTaskMasterInstalled,
    isTaskMasterReady,

    // Handlers
    handleTaskClick,
    handleTaskDetailClose,
    handleTaskStatusChange,
    handleShowPRDEditor,
    handleRefreshPRDs,
    handlePRDSave,
    handleClosePRDEditor,
  };
}

/**
 * useTaskFiltering - Custom hook for filtering, sorting, and organizing tasks
 */
export const useTaskFiltering = (
  tasks: Task[] = [],
  defaultView: ViewMode = 'kanban'
): UseTaskFilteringReturn => {
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<TaskMasterTaskStatus | 'all'>('all');
  const [priorityFilter, setPriorityFilter] = useState<TaskMasterPriority | 'all'>('all');
  const [sortBy, setSortBy] = useState<SortField>('id');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');
  const [viewMode, setViewMode] = useState<ViewMode>(defaultView);
  const [showFilters, setShowFilters] = useState<boolean>(false);

  // Get unique status values from tasks
  const statuses = useMemo<TaskMasterTaskStatus[]>(() => {
    const statusSet = new Set<TaskMasterTaskStatus>(
      tasks.map((task) => task.status).filter(Boolean) as TaskMasterTaskStatus[]
    );
    return Array.from(statusSet).sort();
  }, [tasks]);

  // Get unique priority values from tasks
  const priorities = useMemo<TaskMasterPriority[]>(() => {
    const prioritySet = new Set<TaskMasterPriority>(
      tasks.map((task) => task.priority).filter(Boolean) as TaskMasterPriority[]
    );
    return Array.from(prioritySet).sort();
  }, [tasks]);

  // Filter and sort tasks
  const filteredAndSortedTasks = useMemo<Task[]>(() => {
    const filtered = tasks.filter((task) => {
      // Text search
      const searchLower = searchTerm.toLowerCase();
      const matchesSearch =
        !searchTerm ||
        task.title.toLowerCase().includes(searchLower) ||
        task.description?.toLowerCase().includes(searchLower) ||
        task.id.toString().includes(searchLower);

      // Status filter
      const matchesStatus = statusFilter === 'all' || task.status === statusFilter;

      // Priority filter
      const matchesPriority = priorityFilter === 'all' || task.priority === priorityFilter;

      return matchesSearch && matchesStatus && matchesPriority;
    });

    // Sort tasks
    filtered.sort((a, b) => {
      let aVal: string | number | Date | null = null;
      let bVal: string | number | Date | null = null;

      switch (sortBy) {
        case 'title':
          aVal = a.title.toLowerCase();
          bVal = b.title.toLowerCase();
          break;
        case 'status': {
          // Custom status ordering: pending, in-progress, done, blocked, deferred, cancelled
          const statusOrder: Record<TaskMasterTaskStatus, number> = {
            pending: 1,
            'in-progress': 2,
            done: 3,
            blocked: 4,
            deferred: 5,
            cancelled: 6,
          };
          aVal = statusOrder[a.status] || 99;
          bVal = statusOrder[b.status] || 99;
          break;
        }
        case 'priority': {
          // Custom priority ordering: high should be sorted first in descending
          const priorityOrder: Record<TaskMasterPriority, number> = {
            high: 3,
            medium: 2,
            low: 1,
          };
          aVal = a.priority ? priorityOrder[a.priority] : 0;
          bVal = b.priority ? priorityOrder[b.priority] : 0;
          break;
        }
        case 'updated':
          aVal = new Date(a.updatedAt || a.createdAt || 0);
          bVal = new Date(b.updatedAt || b.createdAt || 0);
          break;
        case 'id':
        default: {
          // Handle numeric and dotted IDs (1, 1.1, 1.2, 2, 2.1, etc.)
          const parseId = (id: string): number[] => {
            const parts = id.toString().split('.');
            return parts.map((part) => parseInt(part, 10));
          };

          const aIds = parseId(a.id);
          const bIds = parseId(b.id);

          // Compare each part
          for (let i = 0; i < Math.max(aIds.length, bIds.length); i++) {
            const aId = aIds[i] || 0;
            const bId = bIds[i] || 0;
            if (aId !== bId) {
              aVal = aId;
              bVal = bId;
              break;
            }
          }
          break;
        }
      }

      if (sortBy === 'updated') {
        return sortOrder === 'asc'
          ? (aVal as Date).getTime() - (bVal as Date).getTime()
          : (bVal as Date).getTime() - (aVal as Date).getTime();
      }

      if (typeof aVal === 'string' && typeof bVal === 'string') {
        return sortOrder === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }

      if (typeof aVal === 'number' && typeof bVal === 'number') {
        return sortOrder === 'asc' ? aVal - bVal : bVal - aVal;
      }

      // If values are not comparable, return 0 (no sorting change)
      return 0;
    });

    return filtered;
  }, [tasks, searchTerm, statusFilter, priorityFilter, sortBy, sortOrder]);

  // Organize tasks by status for Kanban view
  const kanbanColumns = useMemo<KanbanColumn[]>(() => {
    const allColumns: KanbanColumn[] = [
      {
        id: 'pending',
        title: '📋 To Do',
        status: 'pending',
        color: 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700',
        headerColor: 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200',
        tasks: [],
      },
      {
        id: 'in-progress',
        title: '🚀 In Progress',
        status: 'in-progress',
        color: 'bg-blue-50 dark:bg-blue-900/50 border-blue-200 dark:border-blue-700',
        headerColor: 'bg-blue-100 dark:bg-blue-800 text-blue-800 dark:text-blue-200',
        tasks: [],
      },
      {
        id: 'done',
        title: '✅ Done',
        status: 'done',
        color: 'bg-emerald-50 dark:bg-emerald-900/50 border-emerald-200 dark:border-emerald-700',
        headerColor: 'bg-emerald-100 dark:bg-emerald-800 text-emerald-800 dark:text-emerald-200',
        tasks: [],
      },
      {
        id: 'blocked',
        title: '🚫 Blocked',
        status: 'blocked',
        color: 'bg-red-50 dark:bg-red-900/50 border-red-200 dark:border-red-700',
        headerColor: 'bg-red-100 dark:bg-red-800 text-red-800 dark:text-red-200',
        tasks: [],
      },
      {
        id: 'deferred',
        title: '⏳ Deferred',
        status: 'deferred',
        color: 'bg-amber-50 dark:bg-amber-900/50 border-amber-200 dark:border-amber-700',
        headerColor: 'bg-amber-100 dark:bg-amber-800 text-amber-800 dark:text-amber-200',
        tasks: [],
      },
      {
        id: 'cancelled',
        title: '❌ Cancelled',
        status: 'cancelled',
        color: 'bg-gray-50 dark:bg-gray-900/50 border-gray-200 dark:border-gray-700',
        headerColor: 'bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200',
        tasks: [],
      },
    ];

    // Only show columns that have tasks or are part of the main workflow
    const mainWorkflowStatuses: TaskMasterTaskStatus[] = ['pending', 'in-progress', 'done'];
    const columnsWithTasks = allColumns.filter((column) => {
      const hasTask = filteredAndSortedTasks.some((task) => task.status === column.status);
      const isMainWorkflow = mainWorkflowStatuses.includes(column.status);
      return hasTask || isMainWorkflow;
    });

    return columnsWithTasks.map((column) => ({
      ...column,
      tasks: filteredAndSortedTasks.filter((task) => task.status === column.status),
    }));
  }, [filteredAndSortedTasks]);

  const handleSortChange = useCallback(
    (newSortBy: SortField) => {
      if (sortBy === newSortBy) {
        setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
      } else {
        setSortBy(newSortBy);
        setSortOrder('asc');
      }
    },
    [sortBy, sortOrder]
  );

  const clearFilters = useCallback(() => {
    setSearchTerm('');
    setStatusFilter('all');
    setPriorityFilter('all');
  }, []);

  return {
    // State
    searchTerm,
    setSearchTerm,
    statusFilter,
    setStatusFilter,
    priorityFilter,
    setPriorityFilter,
    sortBy,
    setSortBy,
    sortOrder,
    setSortOrder,
    viewMode,
    setViewMode,
    showFilters,
    setShowFilters,

    // Computed values
    statuses,
    priorities,
    filteredAndSortedTasks,
    kanbanColumns,

    // Actions
    handleSortChange,
    clearFilters,
  };
};

/**
 * useTaskMasterSetup - Hook for TaskMaster setup wizard
 */
export const useTaskMasterSetup = (
  currentProject: Project | null,
  onComplete?: () => void,
  _onClose?: () => void
): UseTaskMasterSetupReturn => {
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [setupData, setSetupData] = useState<SetupData>({
    projectRoot: '',
    initGit: true,
    storeTasksInGit: true,
    addAliases: true,
    skipInstall: false,
    rules: ['claude'],
    mcpConfigured: false,
    prdContent: '',
  });

  const totalSteps = 4;

  useEffect(() => {
    if (currentProject) {
      setSetupData((prev) => ({
        ...prev,
        projectRoot: currentProject.path || '',
      }));
    }
  }, [currentProject]);

  const handleNext = async () => {
    setError(null);

    try {
      if (currentStep === 1) {
        // Validate project configuration
        if (!setupData.projectRoot) {
          setError('Project root path is required');
          return;
        }
        setCurrentStep(2);
      } else if (currentStep === 2) {
        // Check MCP server status
        setLoading(true);
        try {
          const mcpStatus = await api.get('/mcp-utils/taskmaster-server');
          const mcpData = await mcpStatus.json();
          setSetupData((prev) => ({
            ...prev,
            mcpConfigured: mcpData.hasMCPServer && mcpData.isConfigured,
          }));
          setCurrentStep(3);
        } catch (_err) {
          setError(
            'Failed to check MCP server status. You can continue but some features may not work.'
          );
          setCurrentStep(3);
        }
      } else if (currentStep === 3) {
        // Validate PRD step
        if (!setupData.prdContent.trim()) {
          setError('Please create or import a PRD to continue');
          return;
        }
        setCurrentStep(4);
      } else if (currentStep === 4) {
        // Complete setup
        await completeSetup();
      }
    } catch (err) {
      setError((err as Error).message || 'An error occurred');
    } finally {
      setLoading(false);
    }
  };

  const handlePrevious = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
      setError(null);
    }
  };

  const completeSetup = async () => {
    setLoading(true);
    try {
      // Initialize TaskMaster project
      const initResponse = await api.post('/taskmaster/initialize', {
        projectRoot: setupData.projectRoot,
        initGit: setupData.initGit,
        storeTasksInGit: setupData.storeTasksInGit,
        addAliases: setupData.addAliases,
        skipInstall: setupData.skipInstall,
        rules: setupData.rules,
        yes: true,
      });

      if (!initResponse.ok) {
        throw new Error('Failed to initialize TaskMaster project');
      }

      // Save PRD content if provided
      if (setupData.prdContent.trim()) {
        const prdResponse = await api.post('/taskmaster/save-prd', {
          projectRoot: setupData.projectRoot,
          content: setupData.prdContent,
        });

        if (!prdResponse.ok) {
          console.warn('Failed to save PRD content');
        }
      }

      // Parse PRD to generate initial tasks
      if (setupData.prdContent.trim()) {
        const parseResponse = await api.post('/taskmaster/parse-prd', {
          projectRoot: setupData.projectRoot,
          input: '.taskmaster/docs/prd.txt',
          numTasks: '10',
          research: false,
          force: false,
        });

        if (!parseResponse.ok) {
          console.warn('Failed to parse PRD and generate tasks');
        }
      }

      onComplete?.();
      _onClose?.();
    } catch (err) {
      setError((err as Error).message || 'Failed to complete TaskMaster setup');
    } finally {
      setLoading(false);
    }
  };

  return {
    currentStep,
    totalSteps,
    loading,
    error,
    setupData,
    setSetupData,
    handleNext,
    handlePrevious,
  };
};

/**
 * useTaskMasterWebSocket - Custom hook for handling TaskMaster-specific WebSocket messages
 */

// Export default
export default useTaskFiltering;
