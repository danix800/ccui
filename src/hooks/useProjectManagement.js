import { useEffect } from 'react';
import { api } from '../utils/api';

export const useProjectManagement = ({
  selectedProject,
  selectedSession,
  expandedProjects,
  setExpandedProjects,
  editingProject,
  setEditingProject,
  editingName,
  setEditingName,
  deleteConfirmation,
  setDeleteConfirmation,
  deletingProjects,
  setDeletingProjects,
  deleteAllSessionsConfirmation,
  setDeleteAllSessionsConfirmation,
  t
}) => {

  // Auto-expand project folder when a session is selected
  useEffect(() => {
    if (selectedSession && selectedProject) {
      setExpandedProjects(prev => {
        // Only create a new Set if the project is not already expanded
        if (prev.has(selectedProject.name)) {
          return prev; // Return same reference to avoid re-render
        }
        return new Set([...prev, selectedProject.name]);
      });
    }
  }, [selectedSession?.id, selectedProject?.name, setExpandedProjects]);

  const toggleProject = (projectName) => {
    const newExpanded = new Set();
    // If clicking the already-expanded project, collapse it (newExpanded stays empty)
    // If clicking a different project, expand only that one
    if (!expandedProjects.has(projectName)) {
      newExpanded.add(projectName);
    }
    setExpandedProjects(newExpanded);
  };

  const startEditing = (project) => {
    setEditingProject(project.name);
    setEditingName(project.displayName);
  };

  const cancelEditing = () => {
    setEditingProject(null);
    setEditingName('');
  };

  const saveProjectName = async (projectName) => {
    try {
      const response = await api.renameProject(projectName, editingName);

      if (response.ok) {
        // Refresh projects to get updated data
        if (window.refreshProjects) {
          window.refreshProjects();
        } else {
          window.location.reload();
        }
      } else {
        console.error('Failed to rename project');
      }
    } catch (error) {
      console.error('Error renaming project:', error);
    }

    setEditingProject(null);
    setEditingName('');
  };

  const deleteProject = (project, getAllSessions) => {
    const sessionCount = getAllSessions(project).length;
    setDeleteConfirmation({ project, sessionCount });
  };

  const confirmDeleteProject = async (onProjectDelete) => {
    if (!deleteConfirmation) return;

    const { project, sessionCount } = deleteConfirmation;
    const isEmpty = sessionCount === 0;

    setDeleteConfirmation(null);
    setDeletingProjects(prev => new Set([...prev, project.name]));

    try {
      const response = await api.deleteProject(project.name, !isEmpty);

      if (response.ok) {
        if (onProjectDelete) {
          onProjectDelete(project.name);
        }
      } else {
        const error = await response.json();
        console.error('Failed to delete project');
        alert(error.error || t('messages.deleteProjectFailed'));
      }
    } catch (error) {
      console.error('Error deleting project:', error);
      alert(t('messages.deleteProjectError'));
    } finally {
      setDeletingProjects(prev => {
        const next = new Set(prev);
        next.delete(project.name);
        return next;
      });
    }
  };

  const confirmDeleteAllSessions = async () => {
    if (!deleteAllSessionsConfirmation) return;

    const { project } = deleteAllSessionsConfirmation;
    setDeleteAllSessionsConfirmation(null);

    try {
      const response = await api.deleteAllSessions(project.name);

      if (response.ok) {
        // Refresh projects to update the UI
        if (window.refreshProjects) {
          window.refreshProjects();
        }
      } else {
        const error = await response.json();
        console.error('Failed to delete all sessions');
        alert(error.error || t('messages.deleteAllSessionsFailed'));
      }
    } catch (error) {
      console.error('Error deleting all sessions:', error);
      alert(t('messages.deleteAllSessionsError'));
    }
  };

  return {
    toggleProject,
    startEditing,
    cancelEditing,
    saveProjectName,
    deleteProject,
    confirmDeleteProject,
    confirmDeleteAllSessions
  };
};