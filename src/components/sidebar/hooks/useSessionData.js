import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Custom hook for processing session data within a project
 * @param {Object} project - The project object
 * @param {Function} getAllSessions - Function to get all sessions for a project
 * @param {Object} activeSessions - Active sessions data
 * @param {number} currentTime - Current timestamp
 * @returns {Object} Processed session data and utility functions
 */
export const useSessionData = (project, getAllSessions, activeSessions, currentTime) => {
  const { t } = useTranslation('sidebar');

  // Get active sessions for the project
  const projectActiveSessions = useMemo(() => {
    return getAllSessions(project)
      .map(s => activeSessions[s.id])
      .filter(s => s && s.status && s.status !== 'idle');
  }, [project, getAllSessions, activeSessions]);

  // Check if project has any active sessions
  const hasActiveSessions = projectActiveSessions.length > 0;

  // Get the primary project status
  const projectStatus = useMemo(() => {
    if (!hasActiveSessions) return null;

    return projectActiveSessions.find(s => s.status === 'waiting_input')?.status ||
           projectActiveSessions.find(s => s.status === 'running')?.status ||
           projectActiveSessions[0]?.status;
  }, [projectActiveSessions, hasActiveSessions]);

  // Process individual session data
  const processSessionData = (session) => {
    const isCursorSession = session.__provider === 'cursor';
    const isCodexSession = session.__provider === 'codex';

    const getSessionDate = () => {
      if (isCursorSession) return new Date(session.createdAt);
      if (isCodexSession) return new Date(session.createdAt || session.lastActivity);
      return new Date(session.lastActivity);
    };

    const getSessionName = () => {
      if (isCursorSession) return session.name || t('projects.untitledSession');
      if (isCodexSession) return session.summary || session.name || t('projects.codexSession');
      return session.summary || t('projects.newSession');
    };

    const getSessionTime = () => {
      if (isCursorSession) return session.createdAt;
      if (isCodexSession) return session.createdAt || session.lastActivity;
      return session.lastActivity;
    };

    const sessionDate = getSessionDate();
    const sessionName = getSessionName();
    const sessionTime = getSessionTime();
    const messageCount = session.messageCount || 0;

    const activeSessionInfo = activeSessions[session.id];
    const sessionStatus = activeSessionInfo?.status;
    const hasActiveStatus = sessionStatus && sessionStatus !== 'idle';

    return {
      isCursorSession,
      isCodexSession,
      sessionDate,
      sessionName,
      sessionTime,
      messageCount,
      sessionStatus,
      hasActiveStatus,
      diffInMinutes: Math.floor((currentTime - sessionDate) / (1000 * 60))
    };
  };

  // Get session count display
  const getSessionCountDisplay = () => {
    const sessionCount = getAllSessions(project).length;
    const hasMore = project.sessionMeta?.hasMore !== false;
    const count = hasMore && sessionCount >= 5 ? `${sessionCount}+` : sessionCount;
    return `${count} session${count === 1 ? '' : 's'}`;
  };

  return {
    projectActiveSessions,
    hasActiveSessions,
    projectStatus,
    processSessionData,
    getSessionCountDisplay
  };
};