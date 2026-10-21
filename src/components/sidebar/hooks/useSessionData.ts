import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

// Type definitions
import type { SessionData } from '@/types/hooks';
import type { ProjectViewModel, SessionListItem } from '@shared/models';

interface ActiveSession {
  status: 'idle' | 'running' | 'waiting_input' | string;
}

interface ActiveSessions {
  [sessionId: string]: ActiveSession;
}

type GetAllSessionsFunction = (project: ProjectViewModel) => SessionListItem[];

interface UseSessionDataReturn {
  projectActiveSessions: ActiveSession[];
  hasActiveSessions: boolean;
  projectStatus: string | null;
  processSessionData: (session: SessionListItem) => SessionData;
  getSessionCountDisplay: () => string;
}

/**
 * Custom hook for processing session data within a project
 */
export const useSessionData = (
  project: ProjectViewModel,
  getAllSessions: GetAllSessionsFunction,
  activeSessions: ActiveSessions | string[] | undefined,
  currentTime: Date
): UseSessionDataReturn => {
  const { t } = useTranslation('sidebar');

  // Get active sessions for the project
  const projectActiveSessions = useMemo(() => {
    const sessions = getAllSessions(project);
    return sessions
      .map((s) => {
        const sessionId = s.session_id ?? s.id ?? '';
        if (Array.isArray(activeSessions)) {
          return activeSessions.includes(sessionId) ? { status: 'running' } : null;
        }
        return activeSessions && sessionId ? activeSessions[sessionId] : null;
      })
      .filter((s): s is ActiveSession => s != null && s.status != null && s.status !== 'idle');
  }, [project, getAllSessions, activeSessions]);

  // Check if project has any active sessions
  const hasActiveSessions = projectActiveSessions.length > 0;

  // Get the primary project status
  const projectStatus = useMemo((): string | null => {
    if (!hasActiveSessions) return null;

    return (
      projectActiveSessions.find((s) => s.status === 'waiting_input')?.status ||
      projectActiveSessions.find((s) => s.status === 'running')?.status ||
      projectActiveSessions[0]?.status ||
      null
    );
  }, [projectActiveSessions, hasActiveSessions]);

  // Process individual session data
  const processSessionData = (session: SessionListItem): SessionData => {
    const isCursorSession = session.provider === 'cursor';
    const isCodexSession = session.provider === 'codex';
    const isOpencodeSession = session.provider === 'opencode';
    const isDshSession = session.provider === 'dsh';

    const getSessionDate = (): Date => {
      return new Date(session.lastActivity);
    };

    const getSessionName = (): string => {
      if (isCursorSession) return session.summary || t('projects.untitledSession');
      if (isCodexSession) return session.summary || t('projects.codexSession');
      if (isOpencodeSession) return session.summary || t('projects.opencodeSession');
      if (isDshSession) return session.summary || t('projects.dshSession');
      return session.summary || t('projects.newSession');
    };

    const getSessionTime = (): string => {
      return session.lastActivity;
    };

    const sessionDate = getSessionDate();
    const sessionName = getSessionName();
    const sessionTime = getSessionTime();
    const messageCount = session.messageCount;

    const sessionId = session.id;
    const activeSessionInfo = Array.isArray(activeSessions)
      ? activeSessions.includes(sessionId)
        ? { status: 'running' }
        : null
      : activeSessions && sessionId
        ? activeSessions[sessionId]
        : null;
    const sessionStatus = activeSessionInfo?.status;
    const hasActiveStatus = Boolean(sessionStatus && sessionStatus !== 'idle');

    const now = currentTime.getTime();

    return {
      isCursorSession,
      isCodexSession,
      isOpencodeSession,
      isDshSession,
      sessionDate,
      sessionName,
      sessionTime,
      messageCount,
      sessionStatus,
      hasActiveStatus,
      diffInMinutes: Math.floor((now - sessionDate.getTime()) / (1000 * 60)),
    };
  };

  // Get session count display
  const getSessionCountDisplay = (): string => {
    const sessionCount = getAllSessions(project).length;
    const hasMore = project.sessionMeta?.hasMore !== false;
    const count = hasMore && sessionCount >= 5 ? `${sessionCount}+` : sessionCount.toString();
    return `${count} session${count === '1' ? '' : 's'}`;
  };

  return {
    projectActiveSessions,
    hasActiveSessions,
    projectStatus: projectStatus,
    processSessionData,
    getSessionCountDisplay,
  };
};
