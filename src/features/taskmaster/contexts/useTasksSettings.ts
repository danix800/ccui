import { createContext, useContext } from 'react';

import type { UnknownRecord } from '../../../../shared/models/core/common.js';
import type { Dispatch, SetStateAction } from 'react';

export interface TasksSettingsContextType {
  tasksEnabled: boolean;
  setTasksEnabled: Dispatch<SetStateAction<boolean>>;
  toggleTasksEnabled: () => void;
  isTaskMasterInstalled: boolean | null;
  isTaskMasterReady: boolean | null;
  installationStatus: UnknownRecord | null;
  isCheckingInstallation: boolean;
}

export const TasksSettingsContext = createContext<TasksSettingsContextType>({
  tasksEnabled: true,
  setTasksEnabled: () => {},
  toggleTasksEnabled: () => {},
  isTaskMasterInstalled: null,
  isTaskMasterReady: null,
  installationStatus: null,
  isCheckingInstallation: true,
});

export const useTasksSettings = (): TasksSettingsContextType => {
  const context = useContext(TasksSettingsContext);
  if (!context) {
    throw new Error('useTasksSettings must be used within a TasksSettingsProvider');
  }
  return context;
};
