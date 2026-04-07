import React, { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '@/contexts/useAuth';
import { useWebSocketContext } from '@/contexts/useWebSocketContext';
import { TaskMasterContext } from '@/features/taskmaster/contexts/useTaskMaster';
import { useTaskMasterWebSocket } from '@/features/taskmaster/hooks/useTaskMasterWebSocket';
import { TaskMasterProjectService } from '@/features/taskmaster/services/taskMasterProjectService';
import { TaskMasterTaskService } from '@/features/taskmaster/services/taskMasterTaskService';
import { createLogger } from '@/utils/logger';

const log = createLogger('TaskMasterContext');

import type { TaskMasterTask } from '@/features/taskmaster/services/taskMasterTaskService';
import type { ProjectViewModel } from '@shared/models';
import type { ProjectTaskMasterInfo } from '@shared/models/core/project';
import type { ReactNode } from 'react';

export interface TaskMasterContextType {
  // TaskMaster project state
  projects: ProjectViewModel[];
  currentProject: ProjectViewModel | null;
  projectTaskMaster?: ProjectTaskMasterInfo | null;

  // MCP server state
  mcpServerStatus: MCPServerStatus | null;

  // Tasks state
  tasks: TaskMasterTask[];
  nextTask: TaskMasterTask | null;

  // Loading states
  isLoading: boolean;
  isLoadingTasks: boolean;
  isLoadingMCP: boolean;

  // Error state
  error: ErrorState | null;

  // Actions
  refreshProjects: () => Promise<void> | void;
  setCurrentProject: (project: ProjectViewModel | null) => Promise<void> | void;
  refreshTasks: () => Promise<void>;
  refreshMCPStatus: () => Promise<void> | void;
  clearError: () => void;
}

export interface MCPServerStatus {
  hasMCPServer?: boolean;
  isConfigured?: boolean;
  hasApiKeys?: boolean;
  scope?: 'user' | 'local';
  reason?: string;
  hasConfig?: boolean;
  configPath?: string;
  availableServers?: string[];
  config?: {
    command?: string;
    args?: string[];
    url?: string;
    envVars?: string[];
    type?: 'stdio' | 'http' | 'unknown';
  };
  error?: string;
  message?: string;
}

export interface ErrorState {
  message: string;
  context: string;
  timestamp: string;
}

interface TaskMasterContextProps {
  children: ReactNode;
}

export const TaskMasterProvider: React.FC<TaskMasterContextProps> = ({ children }) => {
  // Get WebSocket messages from shared context to avoid duplicate connections
  const { messages } = useWebSocketContext();

  // Authentication context
  const { user, token, isLoading: authLoading } = useAuth();

  // State
  const [projects, setProjects] = useState<ProjectViewModel[]>([]);
  const [currentProject, setCurrentProjectState] = useState<ProjectViewModel | null>(null);
  const [projectTaskMaster, setProjectTaskMaster] = useState<
    ProjectTaskMasterInfo | null | undefined
  >(null);
  const [mcpServerStatus, setMCPServerStatus] = useState<MCPServerStatus | null>(null);
  const [tasks, setTasks] = useState<TaskMasterTask[]>([]);
  const [nextTask, setNextTask] = useState<TaskMasterTask | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isLoadingTasks, setIsLoadingTasks] = useState<boolean>(false);
  const [isLoadingMCP, setIsLoadingMCP] = useState<boolean>(false);
  const [error, setError] = useState<ErrorState | null>(null);

  // Helper to handle API errors
  const handleError = useCallback((err: Error | unknown, context: string): void => {
    const errorMessage = err instanceof Error ? err.message : `Failed to ${context}`;
    log.error(`TaskMaster ${context} error`, { err });
    setError({
      message: errorMessage,
      context,
      timestamp: new Date().toISOString(),
    });
  }, []);

  // Clear error state
  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const currentProjectRef = useRef<ProjectViewModel | null>(null);
  useEffect(() => {
    currentProjectRef.current = currentProject;
  }, [currentProject]);

  // This will be defined after the functions are declared

  // Refresh projects with TaskMaster metadata
  const refreshProjects = useCallback(async () => {
    try {
      setIsLoading(true);
      clearError();

      const enrichedProjects = await TaskMasterProjectService.fetchProjects({
        user,
        token,
      });

      setProjects(enrichedProjects);

      // If current project is set, update its TaskMaster data
      const currentProject = currentProjectRef.current;
      if (currentProject) {
        const updatedCurrent = TaskMasterProjectService.updateCurrentProjectTaskMasterData(
          currentProject,
          enrichedProjects
        );
        if (updatedCurrent) {
          setCurrentProjectState(updatedCurrent);
          setProjectTaskMaster(updatedCurrent.taskmaster);
        }
      }
    } catch (err) {
      handleError(err, 'load projects');
    } finally {
      setIsLoading(false);
    }
  }, [clearError, handleError, token, user]);

  // Set current project and load its TaskMaster details
  const setCurrentProject = useCallback(
    async (project: ProjectViewModel | null) => {
      try {
        setCurrentProjectState(project);

        const { tasks, nextTask } = TaskMasterTaskService.clearTasks();
        setTasks(tasks);
        setNextTask(nextTask);

        setProjectTaskMaster(project?.taskmaster ?? null);
      } catch (err) {
        log.error('Error in setCurrentProject', { err });
        handleError(err, 'set current project');
        setProjectTaskMaster(project?.taskmaster ?? null);
      }
    },
    [handleError]
  );

  // Refresh MCP server status
  const refreshMCPStatus = useCallback(async () => {
    try {
      setIsLoadingMCP(true);
      clearError();

      const mcpStatus = await TaskMasterProjectService.fetchMCPStatus({
        user,
        token,
      });

      setMCPServerStatus(mcpStatus);
    } catch (err) {
      handleError(err, 'check MCP server status');
    } finally {
      setIsLoadingMCP(false);
    }
  }, [clearError, handleError, token, user]);

  // Refresh tasks for current project - load real TaskMaster data
  const refreshTasks = useCallback(async () => {
    try {
      setIsLoadingTasks(true);
      clearError();

      const { tasks, nextTask } = await TaskMasterTaskService.fetchTasks({
        project: currentProject,
        user,
        token,
      });

      setTasks(tasks);
      setNextTask(nextTask);
    } catch (err) {
      log.error('Error loading tasks', { err });
      handleError(err, 'load tasks');
      // Set empty state on error
      const { tasks, nextTask } = TaskMasterTaskService.clearTasks();
      setTasks(tasks);
      setNextTask(nextTask);
    } finally {
      setIsLoadingTasks(false);
    }
  }, [clearError, currentProject, handleError, token, user]);

  // Load initial data on mount or when auth changes
  useEffect(() => {
    if (!authLoading && user && token) {
      refreshProjects();
      refreshMCPStatus();
    } else {
      log.debug('Auth not ready or no user, skipping project load', {
        authLoading,
        hasUser: !!user,
        hasToken: !!token,
      });
    }
  }, [refreshProjects, refreshMCPStatus, authLoading, user, token]);

  // Clear errors when authentication changes
  useEffect(() => {
    if (user && token) {
      clearError();
    }
  }, [user, token, clearError]);

  // Refresh tasks when current project changes
  useEffect(() => {
    if (currentProject?.name && user && token) {
      refreshTasks();
    }
  }, [currentProject?.name, user, token, refreshTasks]);

  // Handle WebSocket messages for TaskMaster updates using custom hook
  useTaskMasterWebSocket(
    messages,
    {
      refreshProjects,
      refreshTasks,
      refreshMCPStatus,
    },
    currentProject
  );

  // Context value
  const contextValue = {
    // State
    projects,
    currentProject,
    projectTaskMaster,
    mcpServerStatus,
    tasks,
    nextTask,
    isLoading,
    isLoadingTasks,
    isLoadingMCP,
    error,

    // Actions
    refreshProjects,
    setCurrentProject,
    refreshTasks,
    refreshMCPStatus,
    clearError,
  };

  return <TaskMasterContext.Provider value={contextValue}>{children}</TaskMasterContext.Provider>;
};

export default TaskMasterContext;
