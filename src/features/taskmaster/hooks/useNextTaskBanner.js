import { useState } from 'react';
import { api } from '../../../utils/api';

export const useNextTaskBanner = (currentProject, refreshProjects, refreshTasks) => {
  const [showDetails, setShowDetails] = useState(false);
  const [showTaskOptions, setShowTaskOptions] = useState(false);
  const [showCreateTaskModal, setShowCreateTaskModal] = useState(false);
  const [showTemplateSelector, setShowTemplateSelector] = useState(false);
  const [showCLI, setShowCLI] = useState(false);
  const [showTaskDetail, setShowTaskDetail] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Handler functions
  const handleInitializeTaskMaster = async () => {
    if (!currentProject) return;

    setIsLoading(true);
    try {
      const response = await api.taskmaster.init(currentProject.name);
      if (response.ok) {
        await refreshProjects();
        setShowTaskOptions(false);
      } else {
        const error = await response.json();
        console.error('Failed to initialize TaskMaster:', error);
        alert(`Failed to initialize TaskMaster: ${error.message}`);
      }
    } catch (error) {
      console.error('Error initializing TaskMaster:', error);
      alert('Error initializing TaskMaster. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreateManualTask = () => {
    setShowCreateTaskModal(true);
    setShowTaskOptions(false);
  };

  const handleParsePRD = () => {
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
    handleParsePRD
  };
};