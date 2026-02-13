import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

// Type definitions
import type { Project, Session } from '../../../types/components';

interface ActiveSession {
  status: 'idle' | 'running' | 'waiting_input' | string;
}

interface ActiveSessions {
  [sessionId: string]: ActiveSession;
}

type GetAllSessionsFunction = (projectName: string) => Session[];

interface SessionData {
  isCursorSession: boolean;
  isCodexSession: boolean;
  sessionDate: Date;
  sessionName: string;
  sessionTime: string;
  messageCount: number;
  sessionStatus?: 'running' | 'waiting_input' | 'idle' | 'completed' | 'error' | string;
  hasActiveStatus: boolean;
  diffInMinutes: number;
}

interface UseSessionDataReturn {
  projectActiveSessions: ActiveSession[];
  hasActiveSessions: boolean;
  projectStatus: string | null;
  processSessionData: (session: Session) => SessionData;
  getSessionCountDisplay: () => string;
}

/**
 * Custom hook for processing session data within a project
 */
export const useSessionData = (
  project: Project,
  getAllSessions: GetAllSessionsFunction,
  activeSessions: ActiveSessions | string[] | undefined,
  currentTime: Date | number
): UseSessionDataReturn => {
  const { t } = useTranslation('sidebar');

  // Get active sessions for the project
  const projectActiveSessions = useMemo(() => {
    const sessions = getAllSessions(project.name);
    return sessions
      .map((s) => {
        const sessionId = s.session_id ?? s.id ?? '';
        if (Array.isArray(activeSessions)) {
          return activeSessions.includes(sessionId) ? { status: 'running' } : null;
        }
        return activeSessions && sessionId ? activeSessions[sessionId] : null;
      })
      .filter((s): s is ActiveSession => s != null && s.status != null && s.status !== 'idle');
  }, [project.name, getAllSessions, activeSessions]);

  // Check if project has any active sessions
  const hasActiveSessions = projectActiveSessions.length > 0;

  // Get the primary project status
  const projectStatus = useMemo(() => {
    if (!hasActiveSessions) return null;

    return (
      projectActiveSessions.find((s) => s.status === 'waiting_input')?.status ||
      projectActiveSessions.find((s) => s.status === 'running')?.status ||
      projectActiveSessions[0]?.status ||
      null
    );
  }, [projectActiveSessions, hasActiveSessions]);

  // Process individual session data
  const processSessionData = (session: Session): SessionData => {
    const isCursorSession = session.__provider === 'cursor';
    const isCodexSession = session.__provider === 'codex';

    const getSessionDate = (): Date => {
      const ts = isCursorSession ? session.createdAt || session.lastActivity : session.lastActivity;
      return new Date(ts || 0);
    };

    const getSessionName = (): string => {
      if (isCursorSession) return session.name || t('projects.untitledSession');
      if (isCodexSession) return session.summary || session.name || t('projects.codexSession');
      return session.summary || t('projects.newSession');
    };

    const getSessionTime = (): string => {
      const ts = isCursorSession ? session.createdAt || session.lastActivity : session.lastActivity;
      return ts || '';
    };

    const sessionDate = getSessionDate();
    const sessionName = getSessionName();
    const sessionTime = getSessionTime();
    const messageCount = session.messageCount || 0;

    const sessionId = session.session_id ?? session.id ?? '';
    const activeSessionInfo = Array.isArray(activeSessions)
      ? activeSessions.includes(sessionId)
        ? { status: 'running' }
        : null
      : activeSessions && sessionId
        ? activeSessions[sessionId]
        : null;
    const sessionStatus = activeSessionInfo?.status;
    const hasActiveStatus = Boolean(sessionStatus && sessionStatus !== 'idle');

    const now = typeof currentTime === 'number' ? currentTime : (currentTime as Date).getTime();

    return {
      isCursorSession,
      isCodexSession,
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
    const sessionCount = getAllSessions(project.name).length;
    const hasMore = project.sessionMeta?.hasMore !== false;
    const count = hasMore && sessionCount >= 5 ? `${sessionCount}+` : sessionCount.toString();
    return `${count} session${count === '1' ? '' : 's'}`;
  };

  return {
    projectActiveSessions,
    hasActiveSessions,
    projectStatus: projectStatus as any,
    processSessionData,
    getSessionCountDisplay,
  };
};
