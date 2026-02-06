import { useCallback } from 'react';

/**
 * Custom hook for managing delete confirmation dialogs and operations
 */
export const useDeleteConfirmation = ({
  deleteConfirmation,
  setDeleteConfirmation,
  sessionDeleteConfirmation,
  setSessionDeleteConfirmation,
  deleteAllSessionsConfirmation,
  setDeleteAllSessionsConfirmation,
  deletingProjects,
  setDeletingProjects,
  onProjectDelete,
  onSessionDelete,
  t
}) => {

  // Project delete confirmation handler
  const confirmDeleteProject = useCallback(async () => {
    if (!deleteConfirmation) return;

    const project = deleteConfirmation;
    setDeleteConfirmation(null);
    setDeletingProjects(prev => new Set([...prev, project.name]));

    try {
      await onProjectDelete(project);
    } catch (error) {
      console.error('Error deleting project:', error);
    } finally {
      setDeletingProjects(prev => {
        const newSet = new Set(prev);
        newSet.delete(project.name);
        return newSet;
      });
    }
  }, [deleteConfirmation, setDeleteConfirmation, setDeletingProjects, onProjectDelete]);

  // Session delete confirmation handler
  const confirmDeleteSession = useCallback(async () => {
    if (!sessionDeleteConfirmation) return;

    const { session, projectName } = sessionDeleteConfirmation;
    setSessionDeleteConfirmation(null);

    try {
      await onSessionDelete(session.id, projectName);
    } catch (error) {
      console.error('Error deleting session:', error);
    }
  }, [sessionDeleteConfirmation, setSessionDeleteConfirmation, onSessionDelete]);

  // Delete all sessions confirmation handler
  const confirmDeleteAllSessions = useCallback(async () => {
    if (!deleteAllSessionsConfirmation) return;

    const { project } = deleteAllSessionsConfirmation;
    setDeleteAllSessionsConfirmation(null);

    try {
      // Delete all sessions for this project
      const projectSessions = project.sessions || [];
      for (const session of projectSessions) {
        await onSessionDelete(session.id, project.name);
      }
    } catch (error) {
      console.error('Error deleting all sessions:', error);
    }
  }, [deleteAllSessionsConfirmation, setDeleteAllSessionsConfirmation, onSessionDelete]);

  // Cancel handlers
  const cancelDeleteProject = useCallback(() => {
    setDeleteConfirmation(null);
  }, [setDeleteConfirmation]);

  const cancelDeleteSession = useCallback(() => {
    setSessionDeleteConfirmation(null);
  }, [setSessionDeleteConfirmation]);

  const cancelDeleteAllSessions = useCallback(() => {
    setDeleteAllSessionsConfirmation(null);
  }, [setDeleteAllSessionsConfirmation]);

  return {
    confirmDeleteProject,
    confirmDeleteSession,
    confirmDeleteAllSessions,
    cancelDeleteProject,
    cancelDeleteSession,
    cancelDeleteAllSessions
  };
};