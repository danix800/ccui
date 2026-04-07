import React, { useEffect, useState } from 'react';

import {
  TasksSettingsContext,
  type TasksSettingsContextType,
} from '@/features/taskmaster/contexts/useTasksSettings';
import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type { UnknownRecord } from '@shared/models/core/common';
import type { ReactNode } from 'react';

const log = createLogger('TasksSettingsContext');

interface TasksSettingsContextProps {
  children: ReactNode;
}

export const TasksSettingsProvider: React.FC<TasksSettingsContextProps> = ({ children }) => {
  const [tasksEnabled, setTasksEnabled] = useState<boolean>(() => {
    // Load from localStorage on initialization
    const saved = localStorage.getItem('tasks-enabled');
    return saved !== null ? JSON.parse(saved) : false; // Default to false
  });

  const [isTaskMasterInstalled, setIsTaskMasterInstalled] = useState<boolean | null>(null);
  const [isTaskMasterReady, setIsTaskMasterReady] = useState<boolean | null>(null);
  const [installationStatus, setInstallationStatus] = useState<UnknownRecord | null>(null);
  const [isCheckingInstallation, setIsCheckingInstallation] = useState<boolean>(true);

  // Save to localStorage whenever tasksEnabled changes
  useEffect(() => {
    localStorage.setItem('tasks-enabled', JSON.stringify(tasksEnabled));
  }, [tasksEnabled]);

  // Check TaskMaster installation status asynchronously on component mount
  useEffect(() => {
    const checkInstallation = async () => {
      try {
        const response = await api.get('/taskmaster/installation-status');
        if (response.ok) {
          const data = await response.json();
          setInstallationStatus(data);
          setIsTaskMasterInstalled(data.installation?.isInstalled || false);
          setIsTaskMasterReady(data.isReady || false);

          // If TaskMaster is not installed and user hasn't explicitly enabled tasks,
          // disable tasks automatically
          const userEnabledTasks = localStorage.getItem('tasks-enabled');
          if (!data.installation?.isInstalled && !userEnabledTasks) {
            setTasksEnabled(false);
          }
        } else {
          log.error('Failed to check TaskMaster installation status');
          setIsTaskMasterInstalled(false);
          setIsTaskMasterReady(false);
        }
      } catch (error) {
        log.error('Error checking TaskMaster installation', { err: error });
        setIsTaskMasterInstalled(false);
        setIsTaskMasterReady(false);
      } finally {
        setIsCheckingInstallation(false);
      }
    };

    // Run check asynchronously without blocking initial render
    setTimeout(checkInstallation, 0);
  }, []);

  const toggleTasksEnabled = () => {
    setTasksEnabled((prev: boolean) => !prev);
  };

  const contextValue: TasksSettingsContextType = {
    tasksEnabled,
    setTasksEnabled,
    toggleTasksEnabled,
    isTaskMasterInstalled,
    isTaskMasterReady,
    installationStatus,
    isCheckingInstallation,
  };

  return (
    <TasksSettingsContext.Provider value={contextValue}>{children}</TasksSettingsContext.Provider>
  );
};
