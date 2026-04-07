import { useState } from 'react';

import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type { ProjectViewModel } from '@shared/models';

const log = createLogger('useNextTaskBanner');

interface UseNextTaskBannerReturn {
  showDetails: boolean;
  setShowDetails: (show: boolean) => void;
  showTaskOptions: boolean;
  setShowTaskOptions: (show: boolean) => void;
  showCreateTaskModal: boolean;
  setShowCreateTaskModal: (show: boolean) => void;
  showTemplateSelector: boolean;
  setShowTemplateSelector: (show: boolean) => void;
  showCLI: boolean;
  setShowCLI: (show: boolean) => void;
  showTaskDetail: boolean;
  setShowTaskDetail: (show: boolean) => void;
  isLoading: boolean;
  handleInitializeTaskMaster: () => Promise<void>;
  handleCreateManualTask: () => void;
  handleParsePRD: () => void;
}

export const useNextTaskBanner = (
  currentProject: ProjectViewModel | null,
  refreshProjects: () => Promise<void>,
  _refreshTasks: () => Promise<void>
): UseNextTaskBannerReturn => {
  const [showDetails, setShowDetails] = useState<boolean>(false);
  const [showTaskOptions, setShowTaskOptions] = useState<boolean>(false);
  const [showCreateTaskModal, setShowCreateTaskModal] = useState<boolean>(false);
  const [showTemplateSelector, setShowTemplateSelector] = useState<boolean>(false);
  const [showCLI, setShowCLI] = useState<boolean>(false);
  const [showTaskDetail, setShowTaskDetail] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  // Handler functions
  const handleInitializeTaskMaster = async (): Promise<void> => {
    if (!currentProject) return;

    setIsLoading(true);
    try {
      const response = await api.taskmaster.init(currentProject.name);
      if (response.ok) {
        await refreshProjects();
        setShowTaskOptions(false);
      } else {
        const error = await response.json();
        log.error('Failed to initialize TaskMaster', { err: error });
        alert(`Failed to initialize TaskMaster: ${error.message}`);
      }
    } catch (error) {
      log.error('Error initializing TaskMaster', { err: error });
      alert('Error initializing TaskMaster. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreateManualTask = (): void => {
    setShowCreateTaskModal(true);
    setShowTaskOptions(false);
  };

  const handleParsePRD = (): void => {
    setShowTemplateSelector(true);
    setShowTaskOptions(false);
  };

  return {
    showDetails,
    setShowDetails,
    showTaskOptions,
    setShowTaskOptions,
    showCreateTaskModal,
    setShowCreateTaskModal,
    showTemplateSelector,
    setShowTemplateSelector,
    showCLI,
    setShowCLI,
    showTaskDetail,
    setShowTaskDetail,
    isLoading,
    handleInitializeTaskMaster,
    handleCreateManualTask,
    handleParsePRD,
  };
};
