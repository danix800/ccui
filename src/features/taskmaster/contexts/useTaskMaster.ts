import { createContext, useContext } from 'react';

import type { TaskMasterContextType } from './TaskMasterContext';

export const TaskMasterContext = createContext<TaskMasterContextType>({
  projects: [],
  currentProject: null,
  projectTaskMaster: null,
  mcpServerStatus: null,
  tasks: [],
  nextTask: null,
  isLoading: false,
  isLoadingTasks: false,
  isLoadingMCP: false,
  error: null,
  refreshProjects: () => {},
  setCurrentProject: () => {},
  refreshTasks: async () => {},
  refreshMCPStatus: () => {},
  clearError: () => {},
});

export const useTaskMaster = (): TaskMasterContextType => {
  const context = useContext(TaskMasterContext);
  if (!context) {
    throw new Error('useTaskMaster must be used within a TaskMasterProvider');
  }
  return context;
};
