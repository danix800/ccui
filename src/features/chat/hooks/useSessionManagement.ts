import { api } from '../../../utils/api';

interface Session {
  id: string;
  name?: string;
  projectPath?: string;
  __projectName?: string;
  [key: string]: any;
}

interface Project {
  name: string;
  sessions?: Session[];
  sessionMeta?: {
    hasMore?: boolean;
    [key: string]: any;
  };
  [key: string]: any;
}

interface SessionStatus {
  status: 'completed' | 'failed' | string;
  [key: string]: any;
}

interface SessionDeleteConfirmation {
  projectName: string;
  sessionId: string;
  sessionTitle: string;
  provider?: string;
}

interface UseSessionManagementProps {
  sessionDeleteConfirmation: SessionDeleteConfirmation | null;
  setSessionDeleteConfirmation: (confirmation: SessionDeleteConfirmation | null) => void;
  editingSession: string | null;
  setEditingSession: (sessionId: string | null) => void;
  editingSessionName: string;
  setEditingSessionName: (name: string) => void;
  loadingSessions: Record<string, boolean>;
  setLoadingSessions: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  additionalSessions: Record<string, Session[]>;
  setAdditionalSessions: React.Dispatch<React.SetStateAction<Record<string, Session[]>>>;
  activeSessions: Record<string, SessionStatus>;
  setActiveSessions: React.Dispatch<React.SetStateAction<Record<string, SessionStatus>>>;
  t: (key: string) => string;
}

interface UseSessionManagementReturn {
  handleSessionClick: (
    session: Session,
    projectName: string,
    onSessionSelect: (session: Session) => void
  ) => void;
  updateSessionSummary: (
    projectName: string,
    sessionId: string,
    newSummary: string
  ) => Promise<void>;
  showDeleteSessionConfirmation: (
    projectName: string,
    sessionId: string,
    sessionTitle: string,
    provider?: string
  ) => void;
  confirmDeleteSession: (onSessionDelete?: (sessionId: string) => void) => Promise<void>;
  loadMoreSessions: (project: Project) => Promise<void>;
}

export const useSessionManagement = ({
  sessionDeleteConfirmation,
  setSessionDeleteConfirmation,
  editingSession: _editingSession,
  setEditingSession,
  editingSessionName: _editingSessionName,
  setEditingSessionName,
  loadingSessions,
  setLoadingSessions,
  additionalSessions,
  setAdditionalSessions,
  activeSessions,
  setActiveSessions,
  t,
}: UseSessionManagementProps): UseSessionManagementReturn => {
  // Wrapper to attach project context when session is clicked
  const handleSessionClick = (
    session: Session,
    projectName: string,
    onSessionSelect: (session: Session) => void
  ): void => {
    // If the session has a completed/failed status, acknowledge it to clear the indicator
    const sessionStatus = activeSessions[session.id];
    if (
      sessionStatus &&
      (sessionStatus.status === 'completed' || sessionStatus.status === 'failed')
    ) {
      // Call API to acknowledge and remove from active sessions
      api.acknowledgeSession(session.id).catch((_err: Error) => {
        console.error('Error acknowledging session:', _err);
      });
      // Optimistically remove from local state
      setActiveSessions((prev) => {
        const updated = { ...prev };
        delete updated[session.id];
        return updated;
      });
    }
    onSessionSelect({ ...session, __projectName: projectName });
  };

  const updateSessionSummary = async (
    projectName: string,
    sessionId: string,
    newSummary: string
  ): Promise<void> => {
    try {
      const response = await api.updateSessionSummary(projectName, sessionId, newSummary);

      if (response.ok) {
        // Refresh projects to get updated session data
        if ((window as any).refreshProjects) {
          (window as any).refreshProjects();
        }
      } else {
        console.error('Failed to update session summary');
      }
    } catch (_error) {
      console.error('Error updating session summary:', _error);
    }

    setEditingSession(null);
    setEditingSessionName('');
  };

  const showDeleteSessionConfirmation = (
    projectName: string,
    sessionId: string,
    sessionTitle: string,
    provider: string = 'claude'
  ): void => {
    setSessionDeleteConfirmation({ projectName, sessionId, sessionTitle, provider });
  };

  const confirmDeleteSession = async (
    onSessionDelete?: (sessionId: string) => void
  ): Promise<void> => {
    if (!sessionDeleteConfirmation) return;

    const { projectName, sessionId, provider } = sessionDeleteConfirmation;
    setSessionDeleteConfirmation(null);

    try {
      console.log('[Sidebar] Deleting session:', { projectName, sessionId, provider });

      // Call the appropriate API based on provider
      let response: Response;
      if (provider === 'codex') {
        response = await api.deleteCodexSession(sessionId);
      } else {
        response = await api.deleteSession(projectName, sessionId);
      }

      console.log('[Sidebar] Delete response:', { ok: response.ok, status: response.status });

      if (response.ok) {
        console.log('[Sidebar] Session deleted successfully, calling callback');
        // Call parent callback if provided
        if (onSessionDelete) {
          onSessionDelete(sessionId);
        } else {
          console.warn('[Sidebar] No onSessionDelete callback provided');
        }
      } else {
        const errorText = await response.text();
        console.error('[Sidebar] Failed to delete session:', {
          status: response.status,
          error: errorText,
        });
        alert(t('messages.deleteSessionFailed'));
      }
    } catch (_error) {
      console.error('[Sidebar] Error deleting session:', _error);
      alert(t('messages.deleteSessionError'));
    }
  };

  const loadMoreSessions = async (project: Project): Promise<void> => {
    // Check if we can load more sessions
    const canLoadMore = project.sessionMeta?.hasMore !== false;

    if (!canLoadMore || loadingSessions[project.name]) {
      return;
    }

    setLoadingSessions((prev) => ({ ...prev, [project.name]: true }));

    try {
      const currentSessionCount =
        (project.sessions?.length || 0) + (additionalSessions[project.name]?.length || 0);
      const response = await api.sessions(project.name, 5, currentSessionCount);

      if (response.ok) {
        const result = await response.json();

        // Store additional sessions locally
        setAdditionalSessions((prev) => ({
          ...prev,
          [project.name]: [...(prev[project.name] || []), ...result.sessions],
        }));

        // Update project metadata if needed
        if (result.hasMore === false) {
          // Mark that there are no more sessions to load
          project.sessionMeta = { ...project.sessionMeta, hasMore: false };
        }
      }
    } catch (_error) {
      console.error('Error loading more sessions:', _error);
    } finally {
      setLoadingSessions((prev) => ({ ...prev, [project.name]: false }));
    }
  };

  return {
    handleSessionClick,
    updateSessionSummary,
    showDeleteSessionConfirmation,
    confirmDeleteSession,
    loadMoreSessions,
  };
};
