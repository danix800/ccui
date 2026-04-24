import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';
import { SessionListResultDtoSchema } from '@shared/models';

import type { SessionStatus } from '@/features/chat/hooks/useSessions';
import type { ProjectViewModel, SessionListItem } from '@shared/models';

const log = createLogger('useSessionManagement');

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
  additionalSessions: Record<string, SessionListItem[]>;
  setAdditionalSessions: React.Dispatch<React.SetStateAction<Record<string, SessionListItem[]>>>;
  activeSessions: Record<string, SessionStatus>;
  setActiveSessions: React.Dispatch<React.SetStateAction<Record<string, SessionStatus>>>;
  t: (key: string) => string;
}

interface UseSessionManagementReturn {
  handleSessionClick: (
    session: SessionListItem,
    projectName: string,
    onSessionSelect: (session: SessionListItem) => void
  ) => void;
  updateSessionTitle: (projectName: string, sessionId: string, newTitle: string) => Promise<void>;
  showDeleteSessionConfirmation: (
    projectName: string,
    sessionId: string,
    sessionTitle: string,
    provider?: string
  ) => void;
  confirmDeleteSession: (onSessionDelete?: (sessionId: string) => void) => Promise<void>;
  loadMoreSessions: (project: ProjectViewModel) => Promise<void>;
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
    session: SessionListItem,
    projectName: string,
    onSessionSelect: (session: SessionListItem) => void
  ): void => {
    // Use session_id as the primary identifier, fallback to id
    const sessionId = session.session_id || session.id;
    if (!sessionId) {
      log.warn('session has no id or session_id', { session });
      onSessionSelect({ ...session, projectName });
      return;
    }

    // If the session has a completed/failed status, acknowledge it to clear the indicator
    const sessionStatus = activeSessions[sessionId];
    if (
      sessionStatus &&
      (sessionStatus.status === 'completed' || sessionStatus.status === 'failed')
    ) {
      // Call API to acknowledge and remove from active sessions
      api.acknowledgeSession(sessionId).catch((_err: Error) => {
        log.error('error acknowledging session', { err: _err });
      });
      // Optimistically remove from local state
      setActiveSessions((prev) => {
        const updated = { ...prev };
        delete updated[sessionId];
        return updated;
      });
    }
    onSessionSelect({ ...session, projectName });
  };

  const updateSessionTitle = async (
    projectName: string,
    sessionId: string,
    newTitle: string
  ): Promise<void> => {
    try {
      const response = await api.updateSessionTitle(projectName, sessionId, newTitle);

      if (response.ok) {
        // In-place update — no full project refresh, no loading spinner
        const w = window as Window & {
          updateSessionInPlace?: (id: string, updates: Record<string, unknown>) => void;
        };
        w.updateSessionInPlace?.(sessionId, { title: newTitle || null });
      } else {
        log.error('failed to update session title');
      }
    } catch (_error) {
      log.error('error updating session title', { err: _error });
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
      // Call the appropriate API based on provider
      let response: Response;
      if (provider === 'codex') {
        response = await api.deleteCodexSession(sessionId);
      } else {
        response = await api.deleteSession(projectName, sessionId);
      }

      if (response.ok) {
        // Call parent callback if provided
        if (onSessionDelete) {
          onSessionDelete(sessionId);
        }
      } else {
        alert(t('messages.deleteSessionFailed'));
      }
    } catch (_error) {
      log.error('error deleting session', { err: _error });
      alert(t('messages.deleteSessionError'));
    }
  };

  const loadMoreSessions = async (project: ProjectViewModel): Promise<void> => {
    // Check if we can load more sessions
    const canLoadMore = project.sessionMeta?.hasMore !== false;

    if (!canLoadMore || loadingSessions[project.name]) {
      return;
    }

    setLoadingSessions((prev) => ({ ...prev, [project.name]: true }));

    try {
      const currentSessionCount =
        (project.sessions?.length || 0) + (additionalSessions[project.name]?.length || 0);
      const response = await api.sessions(project.path, 5, currentSessionCount);

      if (response.ok) {
        const raw = await response.json();
        const parsed = SessionListResultDtoSchema.safeParse(raw);
        if (!parsed.success) {
          log.error('invalid sessions response', { err: parsed.error });
          return;
        }
        const result = parsed.data;

        // Store additional sessions locally
        setAdditionalSessions((prev) => ({
          ...prev,
          [project.name]: [...(prev[project.name] || []), ...result.sessions],
        }));

        // Update project metadata if needed
        if (result.hasMore === false) {
          // Mark that there are no more sessions to load
          project.sessionMeta = project.sessionMeta
            ? { ...project.sessionMeta, hasMore: false }
            : { hasMore: false, totalCount: currentSessionCount + (result.sessions?.length ?? 0) };
        }
      }
    } catch (_error) {
      log.error('error loading more sessions', { err: _error });
    } finally {
      setLoadingSessions((prev) => ({ ...prev, [project.name]: false }));
    }
  };

  return {
    handleSessionClick,
    updateSessionTitle,
    showDeleteSessionConfirmation,
    confirmDeleteSession,
    loadMoreSessions,
  };
};
