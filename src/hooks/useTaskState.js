/**
 * useTaskState.js - Custom hook for TaskMaster state management
 */

import { useState, useEffect } from 'react';
import { useTaskMaster } from '../contexts/TaskMasterContext';
import { useTasksSettings } from '../contexts/TasksSettingsContext';
import { api } from '../utils/api';

export function useTaskState() {
  const [selectedTask, setSelectedTask] = useState(null);
  const [showTaskDetail, setShowTaskDetail] = useState(false);

  // PRD Editor state
  const [showPRDEditor, setShowPRDEditor] = useState(false);
  const [selectedPRD, setSelectedPRD] = useState(null);
  const [existingPRDs, setExistingPRDs] = useState([]);
  const [prdNotification, setPRDNotification] = useState(null);

  // TaskMaster context
  const { tasks, currentProject, refreshTasks, setCurrentProject } = useTaskMaster();
  const { tasksEnabled, isTaskMasterInstalled, isTaskMasterReady } = useTasksSettings();

  // Only show tasks tab if TaskMaster is installed and enabled
  const shouldShowTasksTab = tasksEnabled && isTaskMasterInstalled;

  // Load existing PRDs when current project changes
  useEffect(() => {
    const loadExistingPRDs = async () => {
      if (!currentProject?.name) {
        setExistingPRDs([]);
        return;
      }

      try {
        const response = await api.get(`/taskmaster/prd/${encodeURIComponent(currentProject.name)}`);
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

  const handleTaskClick = (task) => {
    // If task is just an ID (from dependency click), find the full task object
    if (typeof task === 'object' && task.id && !task.title) {
      const fullTask = tasks?.find(t => t.id === task.id);
      if (fullTask) {
        setSelectedTask(fullTask);
        setShowTaskDetail(true);
      }
    } else {
      setSelectedTask(task);
      setShowTaskDetail(true);
    }
  };

  const handleTaskDetailClose = () => {
    setShowTaskDetail(false);
    setSelectedTask(null);
  };

  const handleTaskStatusChange = (taskId, newStatus) => {
    // This would integrate with TaskMaster API to update task status
    console.log('Update task status:', taskId, newStatus);
    refreshTasks?.();
  };

  const handleShowPRDEditor = (prd = null) => {
    setSelectedPRD(prd);
    setShowPRDEditor(true);
  };

  const handleRefreshPRDs = async (showNotification = false) => {
    // Reload existing PRDs
    if (currentProject?.name) {
      try {
        const response = await api.get(`/taskmaster/prd/${encodeURIComponent(currentProject.name)}`);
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
      const response = await api.get(`/taskmaster/prd/${encodeURIComponent(currentProject.name)}`);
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
    tasksEnabled, // Add this missing property
    isTaskMasterInstalled,
    isTaskMasterReady,

    // Handlers
    handleTaskClick,
    handleTaskDetailClose,
    handleTaskStatusChange,
    handleShowPRDEditor,
    handleRefreshPRDs,
    handlePRDSave,
    handleClosePRDEditor
  };
}