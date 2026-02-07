import { api } from '../../../utils/api';

export const useSessionManagement = ({
  sessionDeleteConfirmation,
  setSessionDeleteConfirmation,
  editingSession,
  setEditingSession,
  editingSessionName,
  setEditingSessionName,
  loadingSessions,
  setLoadingSessions,
  additionalSessions,
  setAdditionalSessions,
  activeSessions,
  setActiveSessions,
  t
}) => {

  // Wrapper to attach project context when session is clicked
  const handleSessionClick = (session, projectName, onSessionSelect) => {
    // If the session has a completed/failed status, acknowledge it to clear the indicator
    const sessionStatus = activeSessions[session.id];
    if (sessionStatus && (sessionStatus.status === 'completed' || sessionStatus.status === 'failed')) {
      // Call API to acknowledge and remove from active sessions
      api.acknowledgeSession(session.id).catch(err => {
        console.error('Error acknowledging session:', err);
      });
      // Optimistically remove from local state
      setActiveSessions(prev => {
        const updated = { ...prev };
        delete updated[session.id];
        return updated;
      });
    }
    onSessionSelect({ ...session, __projectName: projectName });
  };

  const updateSessionSummary = async (projectName, sessionId, newSummary) => {
    try {
      const response = await api.updateSessionSummary(projectName, sessionId, newSummary);

      if (response.ok) {
        // Refresh projects to get updated session data
        if (window.refreshProjects) {
          window.refreshProjects();
        }
      } else {
        console.error('Failed to update session summary');
      }
    } catch (error) {
      console.error('Error updating session summary:', error);
    }

    setEditingSession(null);
    setEditingSessionName('');
  };

  const showDeleteSessionConfirmation = (projectName, sessionId, sessionTitle, provider = 'claude') => {
    setSessionDeleteConfirmation({ projectName, sessionId, sessionTitle, provider });
  };

  const confirmDeleteSession = async (onSessionDelete) => {
    if (!sessionDeleteConfirmation) return;

    const { projectName, sessionId, provider } = sessionDeleteConfirmation;
    setSessionDeleteConfirmation(null);

    try {
      console.log('[Sidebar] Deleting session:', { projectName, sessionId, provider });

      // Call the appropriate API based on provider
      let response;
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
        console.error('[Sidebar] Failed to delete session:', { status: response.status, error: errorText });
        alert(t('messages.deleteSessionFailed'));
      }
    } catch (error) {
      console.error('[Sidebar] Error deleting session:', error);
      alert(t('messages.deleteSessionError'));
    }
  };

  const loadMoreSessions = async (project) => {
    // Check if we can load more sessions
    const canLoadMore = project.sessionMeta?.hasMore !== false;

    if (!canLoadMore || loadingSessions[project.name]) {
      return;
    }

    setLoadingSessions(prev => ({ ...prev, [project.name]: true }));

    try {
      const currentSessionCount = (project.sessions?.length || 0) + (additionalSessions[project.name]?.length || 0);
      const response = await api.sessions(project.name, 5, currentSessionCount);

      if (response.ok) {
        const result = await response.json();

        // Store additional sessions locally
        setAdditionalSessions(prev => ({
          ...prev,
          [project.name]: [
            ...(prev[project.name] || []),
            ...result.sessions
          ]
        }));

        // Update project metadata if needed
        if (result.hasMore === false) {
          // Mark that there are no more sessions to load
          project.sessionMeta = { ...project.sessionMeta, hasMore: false };
        }
      }
    } catch (error) {
      console.error('Error loading more sessions:', error);
    } finally {
      setLoadingSessions(prev => ({ ...prev, [project.name]: false }));
    }
  };

  return {
    handleSessionClick,
    updateSessionSummary,
    showDeleteSessionConfirmation,
    confirmDeleteSession,
    loadMoreSessions
  };
};