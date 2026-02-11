import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { useAuth } from '../../../contexts/AuthContext';
import { useWebSocketContext } from '../../../contexts/WebSocketContext';
import { TaskMasterProjectService } from '../services/taskMasterProjectService';
import { TaskMasterTaskService } from '../services/taskMasterTaskService';
import { useTaskMasterWebSocket } from '../hooks/useTaskMasterWebSocket';
import type { Project, Session, Task } from '../../../types/components';

interface TaskMasterContextProps {
  children: React.ReactNode;
}

const TaskMasterContext = createContext({
  // TaskMaster project state
  projects: [],
  currentProject: null,
  projectTaskMaster: null,

  // MCP server state
  mcpServerStatus: null,

  // Tasks state
  tasks: [],
  nextTask: null,

  // Loading states
  isLoading: false,
  isLoadingTasks: false,
  isLoadingMCP: false,

  // Error state
  error: null,

  // Actions
  refreshProjects: () => {},
  setCurrentProject: (project: any) => {},
  refreshTasks: () => {},
  refreshMCPStatus: () => {},
  clearError: () => {},
});

export const useTaskMaster = () => {
  const context = useContext(TaskMasterContext);
  if (!context) {
    throw new Error('useTaskMaster must be used within a TaskMasterProvider');
  }
  return context;
};

export const TaskMasterProvider = ({ children }) => {
  // Get WebSocket messages from shared context to avoid duplicate connections
  const { messages } = useWebSocketContext();

  // Authentication context
  const { user, token, isLoading: authLoading } = useAuth();

  // State
  const [projects, setProjects] = useState<any[]>([]);
  const [currentProject, setCurrentProjectState] = useState<any | null>(null);
  const [projectTaskMaster, setProjectTaskMaster] = useState<any | null>(null);
  const [mcpServerStatus, setMCPServerStatus] = useState<any | null>(null);
  const [tasks, setTasks] = useState<any[]>([]);
  const [nextTask, setNextTask] = useState<any | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isLoadingTasks, setIsLoadingTasks] = useState<boolean>(false);
  const [isLoadingMCP, setIsLoadingMCP] = useState<boolean>(false);
  const [error, setError] = useState<any | null>(null);

  // Helper to handle API errors
  const handleError = (error, context) => {
    console.error(`TaskMaster ${context} error:`, error);
    setError({
      message: error.message || `Failed to ${context}`,
      context,
      timestamp: new Date().toISOString(),
    });
  };

  // Clear error state
  const clearError = useCallback(() => {
    setError(null);
  }, []);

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
  }, [user, token]); // Remove currentProject dependency to avoid infinite loops

  // Set current project and load its TaskMaster details
  const setCurrentProject = useCallback(async (project) => {
    try {
      setCurrentProjectState(project);

      const { tasks, nextTask } = TaskMasterTaskService.clearTasks();
      setTasks(tasks);
      setNextTask(nextTask);

      setProjectTaskMaster(project?.taskmaster || null);
    } catch (err) {
      console.error('Error in setCurrentProject:', err);
      handleError(err, 'set current project');
      setProjectTaskMaster(project?.taskmaster || null);
    }
  }, []);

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
  }, [user, token]);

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
      console.error('Error loading tasks:', err);
      handleError(err, 'load tasks');
      // Set empty state on error
      const { tasks, nextTask } = TaskMasterTaskService.clearTasks();
      setTasks(tasks);
      setNextTask(nextTask);
    } finally {
      setIsLoadingTasks(false);
    }
  }, [currentProject, user, token]);

  // Load initial data on mount or when auth changes
  useEffect(() => {
    if (!authLoading && user && token) {
      refreshProjects();
      refreshMCPStatus();
    } else {
      console.log('Auth not ready or no user, skipping project load:', {
        authLoading,
        user: !!user,
        token: !!token,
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
