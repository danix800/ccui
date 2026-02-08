import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

// Type definitions
interface Project {
  sessionMeta?: {
    hasMore?: boolean;
  };
}

interface Session {
  id: string;
  __provider?: 'cursor' | 'codex' | string;
  name?: string;
  summary?: string;
  createdAt?: string;
  lastActivity: string;
  messageCount?: number;
}

interface ActiveSession {
  status: 'idle' | 'running' | 'waiting_input' | string;
}

interface ActiveSessions {
  [sessionId: string]: ActiveSession;
}

type GetAllSessionsFunction = (project: Project) => Session[];

interface SessionData {
  isCursorSession: boolean;
  isCodexSession: boolean;
  sessionDate: Date;
  sessionName: string;
  sessionTime: string;
  messageCount: number;
  sessionStatus?: string;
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
  activeSessions: ActiveSessions,
  currentTime: number
): UseSessionDataReturn => {
  const { t } = useTranslation('sidebar');

  // Get active sessions for the project
  const projectActiveSessions = useMemo(() => {
    return getAllSessions(project)
      .map(s => activeSessions[s.id])
      .filter((s): s is ActiveSession => s != null && s.status != null && s.status !== 'idle');
  }, [project, getAllSessions, activeSessions]);

  // Check if project has any active sessions
  const hasActiveSessions = projectActiveSessions.length > 0;

  // Get the primary project status
  const projectStatus = useMemo(() => {
    if (!hasActiveSessions) return null;

    return projectActiveSessions.find(s => s.status === 'waiting_input')?.status ||
           projectActiveSessions.find(s => s.status === 'running')?.status ||
           projectActiveSessions[0]?.status || null;
  }, [projectActiveSessions, hasActiveSessions]);

  // Process individual session data
  const processSessionData = (session: Session): SessionData => {
    const isCursorSession = session.__provider === 'cursor';
    const isCodexSession = session.__provider === 'codex';

    const getSessionDate = (): Date => {
      if (isCursorSession) return new Date(session.createdAt || session.lastActivity);
      if (isCodexSession) return new Date(session.createdAt || session.lastActivity);
      return new Date(session.lastActivity);
    };

    const getSessionName = (): string => {
      if (isCursorSession) return session.name || t('projects.untitledSession');
      if (isCodexSession) return session.summary || session.name || t('projects.codexSession');
      return session.summary || t('projects.newSession');
    };

    const getSessionTime = (): string => {
      if (isCursorSession) return session.createdAt || session.lastActivity;
      if (isCodexSession) return session.createdAt || session.lastActivity;
      return session.lastActivity;
    };

    const sessionDate = getSessionDate();
    const sessionName = getSessionName();
    const sessionTime = getSessionTime();
    const messageCount = session.messageCount || 0;

    const activeSessionInfo = activeSessions[session.id];
    const sessionStatus = activeSessionInfo?.status;
    const hasActiveStatus = Boolean(sessionStatus && sessionStatus !== 'idle');

    return {
      isCursorSession,
      isCodexSession,
      sessionDate,
      sessionName,
      sessionTime,
      messageCount,
      sessionStatus,
      hasActiveStatus,
      diffInMinutes: Math.floor((currentTime - sessionDate.getTime()) / (1000 * 60))
    };
  };

  // Get session count display
  const getSessionCountDisplay = (): string => {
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