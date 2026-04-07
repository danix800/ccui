import {
  Search,
  Filter,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  List,
  Grid,
  ChevronDown,
  Columns,
  Plus,
  HelpCircle,
  FileText,
} from 'lucide-react';
import React, { useState, useEffect } from 'react';

import CreateTaskModal from '@/features/taskmaster/components/CreateTaskModal';
import TaskCard from '@/features/taskmaster/components/TaskCard';
import {
  TaskMasterNotConfigured,
  TaskMasterGettingStarted,
  TaskMasterSetupModal,
  TaskMasterHelpGuide,
} from '@/features/taskmaster/components/TaskList/index';
import { useTaskMaster } from '@/features/taskmaster/contexts/useTaskMaster';
import { useTaskFiltering } from '@/features/taskmaster/hooks/useTaskOperations';
import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import { cn } from '@/utils/twUtils';

const log = createLogger('TaskList');

import type {
  Task,
  TaskMasterPriority,
  SortField,
  SortOrder,
  ViewMode,
  PRDFile,
  TaskMasterTaskStatus,
} from '@/features/taskmaster/types';
import type { ProjectViewModel } from '@shared/models';

interface TaskListProps {
  className?: string;
  currentProject: ProjectViewModel | null;
  defaultView?: ViewMode;
  existingPRDs?: PRDFile[];
  onRefreshPRDs?: () => void;
  onShowPRDEditor?: (prd?: PRDFile) => void;
  onTaskClick?: (task: Task) => void;
  onTaskCreated?: () => void;
  showParentTasks?: boolean;
  tasks?: Task[];
}

const TaskList: React.FC<TaskListProps> = ({
  tasks = [],
  onTaskClick,
  className = '',
  showParentTasks = false,
  defaultView = 'kanban',
  currentProject,
  onTaskCreated,
  onShowPRDEditor,
  existingPRDs = [],
  onRefreshPRDs: _onRefreshPRDs,
}: TaskListProps) => {
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [showCLI, setShowCLI] = useState<boolean>(false);
  const [showHelpGuide, setShowHelpGuide] = useState<boolean>(false);
  const [isTaskMasterComplete, setIsTaskMasterComplete] = useState<boolean>(false);
  const [showPRDDropdown, setShowPRDDropdown] = useState<boolean>(false);

  const { projectTaskMaster, refreshProjects, setCurrentProject } = useTaskMaster();

  // Use extracted hook for filtering and sorting
  const {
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
    statuses,
    priorities,
    filteredAndSortedTasks,
    kanbanColumns,
    handleSortChange,
    clearFilters,
  } = useTaskFiltering(tasks, defaultView);

  // Close PRD dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (showPRDDropdown && !(event.target as HTMLElement).closest('.relative')) {
        setShowPRDDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showPRDDropdown]);

  const getSortIcon = (field: SortField) => {
    if (sortBy !== field) return <ArrowUpDown className="w-4 h-4" />;
    return sortOrder === 'asc' ? (
      <ArrowUp className="w-4 h-4" />
    ) : (
      <ArrowDown className="w-4 h-4" />
    );
  };

  // Check if TaskMaster is configured
  const hasTaskMasterDirectory =
    (
      currentProject as ProjectViewModel & {
        taskMasterConfigured?: boolean;
        taskmaster?: { hasTaskmaster?: boolean };
      }
    )?.taskMasterConfigured ||
    (currentProject as ProjectViewModel & { taskmaster?: { hasTaskmaster?: boolean } })?.taskmaster
      ?.hasTaskmaster ||
    (projectTaskMaster as { hasTaskmaster?: boolean })?.hasTaskmaster;

  // Empty state handling
  if (tasks.length === 0) {
    return (
      <div className={cn('text-center py-12', className)}>
        {!hasTaskMasterDirectory ? (
          <TaskMasterNotConfigured
            onInitialize={() => {
              setIsTaskMasterComplete(false);
              setShowCLI(true);
            }}
          />
        ) : (
          <TaskMasterGettingStarted
            currentProject={currentProject}
            existingPRDs={existingPRDs}
            onShowPRDEditor={onShowPRDEditor}
          />
        )}

        <TaskMasterSetupModal
          isOpen={showCLI}
          onClose={() => {
            setShowCLI(false);
            setIsTaskMasterComplete(false);
          }}
          currentProject={currentProject}
          isComplete={isTaskMasterComplete}
          onProcessComplete={(exitCode: number) => {
            setIsTaskMasterComplete(exitCode === 0);
          }}
          refreshProjects={refreshProjects}
          setCurrentProject={setCurrentProject}
        />
      </div>
    );
  }

  return (
    <div className={cn('space-y-4', className)}>
      {/* Header Controls */}
      <div className="flex flex-col lg:flex-row gap-3 lg:items-center lg:justify-between">
        {/* Search Bar */}
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
          <input
            type="text"
            placeholder="Search tasks..."
            value={searchTerm}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearchTerm(e.target.value)}
            className="pl-10 pr-4 py-2 w-full border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* View Toggle */}
          <div className="flex bg-gray-100 dark:bg-gray-800 rounded-lg p-1">
            <button
              onClick={() => setViewMode('kanban')}
              className={cn(
                'p-2 rounded-md transition-colors',
                viewMode === 'kanban'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
              )}
              title="Kanban view"
            >
              <Columns className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={cn(
                'p-2 rounded-md transition-colors',
                viewMode === 'list'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
              )}
              title="List view"
            >
              <List className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode('grid')}
              className={cn(
                'p-2 rounded-md transition-colors',
                viewMode === 'grid'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
              )}
              title="Grid view"
            >
              <Grid className="w-4 h-4" />
            </button>
          </div>

          {/* Filters Toggle */}
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={cn(
              'flex items-center gap-2 px-3 py-2 rounded-lg border transition-colors',
              showFilters
                ? 'bg-blue-50 dark:bg-blue-900 border-blue-200 dark:border-blue-700 text-blue-700 dark:text-blue-300'
                : 'bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
            )}
          >
            <Filter className="w-4 h-4" />
            <span className="hidden sm:inline">Filters</span>
            <ChevronDown
              className={cn('w-4 h-4 transition-transform', showFilters && 'rotate-180')}
            />
          </button>

          {/* Action Buttons */}
          {currentProject && (
            <>
              {/* Help Button */}
              <button
                onClick={() => setShowHelpGuide(true)}
                className="p-2 text-gray-600 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors border border-gray-300 dark:border-gray-600"
                title="TaskMaster Getting Started Guide"
              >
                <HelpCircle className="w-4 h-4" />
              </button>

              {/* PRD Management */}
              <div className="relative">
                {existingPRDs.length > 0 ? (
                  <div className="relative">
                    <button
                      onClick={() => setShowPRDDropdown(!showPRDDropdown)}
                      className="flex items-center gap-2 px-3 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg transition-colors font-medium"
                      title={`${existingPRDs.length} PRD${existingPRDs.length > 1 ? 's' : ''} available`}
                    >
                      <FileText className="w-4 h-4" />
                      <span className="hidden sm:inline">PRDs</span>
                      <span className="px-1.5 py-0.5 text-xs bg-purple-500 rounded-full min-w-[1.25rem] text-center">
                        {existingPRDs.length}
                      </span>
                      <ChevronDown
                        className={cn(
                          'w-3 h-3 transition-transform hidden sm:block',
                          showPRDDropdown && 'rotate-180'
                        )}
                      />
                    </button>

                    {showPRDDropdown && (
                      <div className="absolute right-0 top-full mt-2 w-56 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-xl z-30">
                        <div className="p-2">
                          <button
                            onClick={() => {
                              onShowPRDEditor?.();
                              setShowPRDDropdown(false);
                            }}
                            className="w-full text-left px-3 py-2 text-sm font-medium text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-900/30 rounded flex items-center gap-2"
                          >
                            <Plus className="w-4 h-4" />
                            Create New PRD
                          </button>
                          <div className="border-t border-gray-200 dark:border-gray-700 my-1"></div>
                          <div className="text-xs text-gray-500 dark:text-gray-400 px-3 py-1 font-medium">
                            Existing PRDs:
                          </div>
                          {existingPRDs.map((prd) => (
                            <button
                              key={prd.name}
                              onClick={async () => {
                                try {
                                  const response = await api.get(
                                    `/taskmaster/prd/${encodeURIComponent(currentProject.name)}/${encodeURIComponent(prd.name || '')}`
                                  );
                                  if (response.ok) {
                                    const prdData = await response.json();
                                    onShowPRDEditor?.({
                                      ...prd,
                                      content: prdData.content,
                                    });
                                    setShowPRDDropdown(false);
                                  }
                                } catch (_error) {
                                  log.error('Error loading PRD', { err: _error });
                                }
                              }}
                              className="w-full text-left px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded flex items-center gap-2"
                              title={`Modified: ${prd.modified ? new Date(prd.modified).toLocaleDateString() : 'Unknown'}`}
                            >
                              <FileText className="w-4 h-4" />
                              <span className="truncate">{prd.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <button
                    onClick={() => onShowPRDEditor?.()}
                    className="flex items-center gap-2 px-3 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg transition-colors font-medium"
                    title="Create Product Requirements Document"
                  >
                    <FileText className="w-4 h-4" />
                    <span className="hidden sm:inline">Add PRD</span>
                  </button>
                )}
              </div>

              {/* Add Task Button */}
              {(hasTaskMasterDirectory || tasks.length > 0) && (
                <button
                  onClick={() => setShowCreateModal(true)}
                  className="flex items-center gap-2 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors font-medium"
                  title="Add a new task"
                >
                  <Plus className="w-4 h-4" />
                  <span className="hidden sm:inline">Add Task</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Expanded Filters */}
      {showFilters && (
        <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Status Filter */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Status
              </label>
              <select
                value={statusFilter}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                  setStatusFilter(e.target.value as TaskMasterTaskStatus | 'all')
                }
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">All Statuses</option>
                {statuses.map((status) => (
                  <option key={status} value={status}>
                    {status.charAt(0).toUpperCase() + status.slice(1).replace('-', ' ')}
                  </option>
                ))}
              </select>
            </div>

            {/* Priority Filter */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Priority
              </label>
              <select
                value={priorityFilter}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                  setPriorityFilter(e.target.value as TaskMasterPriority | 'all')
                }
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">All Priorities</option>
                {priorities.map((priority) => (
                  <option key={priority} value={priority}>
                    {priority.charAt(0).toUpperCase() + priority.slice(1)}
                  </option>
                ))}
              </select>
            </div>

            {/* Sort By */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Sort By
              </label>
              <select
                value={`${sortBy}-${sortOrder}`}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                  const [field, order] = e.target.value.split('-');
                  setSortBy(field as SortField);
                  setSortOrder(order as SortOrder);
                }}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
              >
                <option value="id-asc">ID (Ascending)</option>
                <option value="id-desc">ID (Descending)</option>
                <option value="title-asc">Title (A-Z)</option>
                <option value="title-desc">Title (Z-A)</option>
                <option value="status-asc">Status (Pending First)</option>
                <option value="status-desc">Status (Done First)</option>
                <option value="priority-asc">Priority (High First)</option>
                <option value="priority-desc">Priority (Low First)</option>
              </select>
            </div>
          </div>

          {/* Filter Actions */}
          <div className="flex items-center justify-between">
            <div className="text-sm text-gray-600 dark:text-gray-400">
              Showing {filteredAndSortedTasks.length} of {tasks.length} tasks
            </div>
            <button
              onClick={clearFilters}
              className="text-sm text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-medium"
            >
              Clear Filters
            </button>
          </div>
        </div>
      )}

      {/* Quick Sort Buttons */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => handleSortChange('id')}
          className={cn(
            'flex items-center gap-1 px-3 py-1.5 rounded-md text-sm transition-colors',
            sortBy === 'id'
              ? 'bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300'
              : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
          )}
        >
          ID {getSortIcon('id')}
        </button>
        <button
          onClick={() => handleSortChange('status')}
          className={cn(
            'flex items-center gap-1 px-3 py-1.5 rounded-md text-sm transition-colors',
            sortBy === 'status'
              ? 'bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300'
              : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
          )}
        >
          Status {getSortIcon('status')}
        </button>
        <button
          onClick={() => handleSortChange('priority')}
          className={cn(
            'flex items-center gap-1 px-3 py-1.5 rounded-md text-sm transition-colors',
            sortBy === 'priority'
              ? 'bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300'
              : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
          )}
        >
          Priority {getSortIcon('priority')}
        </button>
      </div>

      {/* Task Cards */}
      {filteredAndSortedTasks.length === 0 ? (
        <div className="text-center py-12">
          <div className="text-gray-500 dark:text-gray-400">
            <Search className="w-12 h-12 mx-auto mb-4 opacity-50" />
            <h3 className="text-lg font-medium mb-2">No tasks match your filters</h3>
            <p className="text-sm">Try adjusting your search or filter criteria.</p>
          </div>
        </div>
      ) : viewMode === 'kanban' ? (
        /* Kanban Board Layout */
        <div
          className={cn(
            'grid gap-6',
            kanbanColumns.length === 1 && 'grid-cols-1 max-w-md mx-auto',
            kanbanColumns.length === 2 && 'grid-cols-1 md:grid-cols-2',
            kanbanColumns.length === 3 && 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3',
            kanbanColumns.length === 4 && 'grid-cols-1 md:grid-cols-2 lg:grid-cols-4',
            kanbanColumns.length === 5 &&
              'grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5',
            kanbanColumns.length >= 6 && 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6'
          )}
        >
          {kanbanColumns.map((column) => (
            <div
              key={column.id}
              className={cn(
                'rounded-xl border shadow-sm transition-shadow hover:shadow-md',
                column.color
              )}
            >
              {/* Column Header */}
              <div className={cn('px-4 py-3 rounded-t-xl border-b', column.headerColor)}>
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-sm">{column.title}</h3>
                  <span className="text-xs font-medium px-2 py-1 bg-white/60 dark:bg-black/20 rounded-full">
                    {column.tasks.length}
                  </span>
                </div>
              </div>

              {/* Column Tasks */}
              <div className="p-3 space-y-3 min-h-[200px] max-h-[calc(100vh-300px)] overflow-y-auto">
                {column.tasks.length === 0 ? (
                  <div className="text-center py-8 text-gray-400 dark:text-gray-500">
                    <div className="w-8 h-8 mx-auto mb-2 rounded-full bg-gray-200 dark:bg-gray-700 flex items-center justify-center">
                      <div className="w-3 h-3 rounded-full bg-gray-300 dark:bg-gray-600"></div>
                    </div>
                    <div className="text-xs font-medium text-gray-500 dark:text-gray-400">
                      No tasks yet
                    </div>
                    <div className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                      {column.status === 'pending'
                        ? 'Tasks will appear here'
                        : column.status === 'in-progress'
                          ? 'Move tasks here when started'
                          : column.status === 'done'
                            ? 'Completed tasks appear here'
                            : 'Tasks with this status will appear here'}
                    </div>
                  </div>
                ) : (
                  column.tasks.map((task) => (
                    <div
                      key={task.id}
                      className="transform transition-transform hover:scale-[1.02]"
                    >
                      <TaskCard
                        task={task}
                        onClick={() => onTaskClick?.(task)}
                        showParent={showParentTasks}
                        className="w-full shadow-sm hover:shadow-md transition-shadow cursor-pointer"
                      />
                    </div>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div
          className={cn(
            'gap-4',
            viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3' : 'space-y-4'
          )}
        >
          {filteredAndSortedTasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              onClick={() => onTaskClick?.(task)}
              showParent={showParentTasks}
              className={viewMode === 'grid' ? 'h-full' : ''}
            />
          ))}
        </div>
      )}

      {/* Create Task Modal */}
      {showCreateModal && (
        <CreateTaskModal
          currentProject={currentProject}
          onClose={() => setShowCreateModal(false)}
          onTaskCreated={() => {
            setShowCreateModal(false);
            if (onTaskCreated) onTaskCreated();
          }}
        />
      )}

      {/* Help Guide Modal */}
      <TaskMasterHelpGuide
        isOpen={showHelpGuide}
        onClose={() => setShowHelpGuide(false)}
        onShowPRDEditor={onShowPRDEditor}
      />
    </div>
  );
};

export default TaskList;
