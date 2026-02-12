import { useCallback } from 'react';

import { api } from '../utils/api';

import type { Dispatch, SetStateAction } from 'react';

interface Project {
  name: string;
  path: string;
  sessions?: Session[];
}

interface Session {
  id: string;
  name?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface DeleteConfirmation {
  project: Project;
  sessionCount: number;
}

interface SessionDeleteConfirmation {
  projectName: string;
  sessionId: string;
  sessionTitle: string;
  provider?: string;
}

interface DeleteAllSessionsConfirmation {
  project: Project;
}

interface UseDeleteConfirmationProps {
  deleteConfirmation: DeleteConfirmation | null;
  setDeleteConfirmation: Dispatch<SetStateAction<DeleteConfirmation | null>>;
  sessionDeleteConfirmation: SessionDeleteConfirmation | null;
  setSessionDeleteConfirmation: Dispatch<SetStateAction<SessionDeleteConfirmation | null>>;
  deleteAllSessionsConfirmation: DeleteAllSessionsConfirmation | null;
  setDeleteAllSessionsConfirmation: Dispatch<SetStateAction<DeleteAllSessionsConfirmation | null>>;
  deletingProjects: Set<string>;
  setDeletingProjects: Dispatch<SetStateAction<Set<string>>>;
  onProjectDelete?: (project: Project) => void;
  onSessionDelete: (sessionId: string, projectName: string) => Promise<void>;
  t: (key: string) => string;
}

interface UseDeleteConfirmationReturn {
  confirmDeleteProject: () => Promise<void>;
  confirmDeleteSession: () => Promise<void>;
  confirmDeleteAllSessions: () => Promise<void>;
  cancelDeleteProject: () => void;
  cancelDeleteSession: () => void;
  cancelDeleteAllSessions: () => void;
}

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
  deletingProjects: _deletingProjects,
  setDeletingProjects,
  onProjectDelete,
  onSessionDelete,
  t,
}: UseDeleteConfirmationProps): UseDeleteConfirmationReturn => {
  // Project delete confirmation handler
  const confirmDeleteProject = useCallback(async () => {
    if (!deleteConfirmation) return;

    const { project, sessionCount } = deleteConfirmation;
    const force = sessionCount > 0;

    setDeleteConfirmation(null);
    setDeletingProjects((prev) => new Set([...prev, project.name]));

    try {
      const response = await api.deleteProject(project.name, force);

      if (response.ok) {
        // Update frontend state after successful backend deletion
        if (onProjectDelete) {
          onProjectDelete(project);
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
      setDeletingProjects((prev) => {
        const newSet = new Set(prev);
        newSet.delete(project.name);
        return newSet;
      });
    }
  }, [deleteConfirmation, setDeleteConfirmation, setDeletingProjects, onProjectDelete, t]);

  // Session delete confirmation handler
  const confirmDeleteSession = useCallback(async () => {
    if (!sessionDeleteConfirmation) return;

    const { sessionId, projectName } = sessionDeleteConfirmation;
    setSessionDeleteConfirmation(null);

    try {
      await onSessionDelete(sessionId, projectName);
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
    cancelDeleteAllSessions,
  };
};
