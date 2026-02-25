/**
 * ProjectUpdateStrategy utility for determining if project updates are additive or modifying
 * Helps protect active chat sessions from interference during WebSocket updates
 */

import type { ProjectViewModel, SessionListItem } from '../../shared/models';

/**
 * Update decision interface
 */
export interface UpdateDecision {
  shouldUpdate: boolean;
  reason?: string;
}

/**
 * Update strategy configuration
 */
export interface UpdateStrategyOptions {
  selectedProject: ProjectViewModel | null;
  selectedSession: SessionListItem | null;
  activeSessions: Set<string>;
}

/**
 * Update strategy methods
 */
export interface UpdateStrategyMethods {
  shouldAllowUpdate: (
    currentProjects: ProjectViewModel[],
    updatedProjects: ProjectViewModel[]
  ) => UpdateDecision;
  hasActiveSession: () => boolean;
  isAdditive: (currentProjects: ProjectViewModel[], updatedProjects: ProjectViewModel[]) => boolean;
}

/**
 * Determine if an update is purely additive (new sessions/projects)
 * vs modifying existing selected items that would interfere with active conversations
 *
 * @param currentProjects - Current projects state
 * @param updatedProjects - Updated projects from WebSocket
 * @param selectedProject - Currently selected project
 * @param selectedSession - Currently selected session
 * @returns True if update is purely additive, false if it modifies existing items
 */
export const isUpdateAdditive = (
  currentProjects: ProjectViewModel[] | undefined | null,
  updatedProjects: ProjectViewModel[] | undefined | null,
  selectedProject: ProjectViewModel | null,
  selectedSession: SessionListItem | null
): boolean => {
  if (!selectedProject || !selectedSession) {
    // No active session to protect, allow all updates
    return true;
  }

  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null;

  const getSessionId = (session: unknown): string | null => {
    if (!isRecord(session)) return null;
    const raw =
      session.session_id ??
      session.id ??
      session.sessionId ??
      (session as Record<string, unknown>).sessionID ??
      null;
    if (typeof raw === 'string' && raw) return raw;
    if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
    return null;
  };

  const getAllProjectSessions = (project: ProjectViewModel | undefined | null): unknown[] => {
    if (!project) return [];
    const sessions = (project as unknown as { sessions?: unknown }).sessions;
    return Array.isArray(sessions) ? [...sessions] : [];
  };

  // Find the selected project in both current and updated data
  const currentSelectedProject = currentProjects?.find((p) => p.name === selectedProject.name);
  const updatedSelectedProject = updatedProjects?.find((p) => p.name === selectedProject.name);

  if (!currentSelectedProject || !updatedSelectedProject) {
    // Project structure changed significantly, not purely additive
    return false;
  }

  // Find the selected session in both current and updated project data
  const selectedSessionId = getSessionId(selectedSession);
  const currentSelectedSession = getAllProjectSessions(currentSelectedProject).find(
    (s) => getSessionId(s) === selectedSessionId
  );
  const updatedSelectedSession = getAllProjectSessions(updatedSelectedProject).find(
    (s) => getSessionId(s) === selectedSessionId
  );

  if (!currentSelectedSession || !updatedSelectedSession) {
    // Selected session was deleted or significantly changed, not purely additive
    return false;
  }

  const getTimestamp = (session: unknown, key: 'created' | 'updated'): unknown => {
    if (!isRecord(session)) return null;
    const snake = `${key}_at`;
    const camel = `${key}At`;
    return session[snake] ?? session[camel] ?? (key === 'updated' ? session.lastActivity : null);
  };

  const getTitleOrName = (session: unknown): string | null => {
    if (!isRecord(session)) return null;
    const title = session.title;
    if (typeof title === 'string') return title;
    const name = session.name;
    if (typeof name === 'string') return name;
    return null;
  };

  // Check if the selected session's content has changed (modification vs addition)
  // Compare key fields that would affect the loaded chat interface
  const sessionUnchanged =
    getSessionId(currentSelectedSession) === getSessionId(updatedSelectedSession) &&
    getTitleOrName(currentSelectedSession) === getTitleOrName(updatedSelectedSession) &&
    getTimestamp(currentSelectedSession, 'created') ===
      getTimestamp(updatedSelectedSession, 'created') &&
    getTimestamp(currentSelectedSession, 'updated') ===
      getTimestamp(updatedSelectedSession, 'updated');

  // This is considered additive if the selected session is unchanged
  // (new sessions may have been added elsewhere, but active session is protected)
  return sessionUnchanged;
};

/**
 * Check if there's an active session that needs protection
 * @param selectedSession - Currently selected session
 * @param activeSessions - Set of active session IDs
 * @returns True if there's an active session
 */
export const hasActiveSession = (
  selectedSession: SessionListItem | null,
  activeSessions: Set<string>
): boolean => {
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null;
  const getSessionId = (session: unknown): string | null => {
    if (!isRecord(session)) return null;
    const raw =
      session.session_id ??
      session.id ??
      session.sessionId ??
      (session as Record<string, unknown>).sessionID ??
      null;
    if (typeof raw === 'string' && raw) return raw;
    if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
    return null;
  };
  const selectedSessionId = getSessionId(selectedSession as unknown);

  // Check for two types of active sessions:
  // 1. Existing sessions: selectedSession.session_id exists in activeSessions
  // 2. New sessions: temporary "new-session-*" identifiers in activeSessions (before real session ID is received)
  return (
    (selectedSessionId && activeSessions.has(selectedSessionId)) ||
    (activeSessions.size > 0 &&
      Array.from(activeSessions).some((id) => id.startsWith('new-session-')))
  );
};

/**
 * Create an update strategy for protecting active sessions
 * @param options - Configuration options
 * @returns Update strategy methods
 */
export const createUpdateStrategy = ({
  selectedProject,
  selectedSession,
  activeSessions,
}: UpdateStrategyOptions): UpdateStrategyMethods => {
  return {
    /**
     * Check if update should be allowed based on session protection rules
     * @param currentProjects - Current projects state
     * @param updatedProjects - Updated projects from WebSocket
     * @returns Update decision
     */
    shouldAllowUpdate: (
      currentProjects: ProjectViewModel[],
      updatedProjects: ProjectViewModel[]
    ): UpdateDecision => {
      const hasActive = hasActiveSession(selectedSession, activeSessions);

      if (!hasActive) {
        return { shouldUpdate: true };
      }

      const isAdditive = isUpdateAdditive(
        currentProjects,
        updatedProjects,
        selectedProject,
        selectedSession
      );

      if (!isAdditive) {
        return {
          shouldUpdate: false,
          reason: 'Update would modify existing selected session/project',
        };
      }

      return { shouldUpdate: true };
    },

    /**
     * Check if there's an active session
     * @returns True if active session exists
     */
    hasActiveSession: (): boolean => hasActiveSession(selectedSession, activeSessions),

    /**
     * Check if update is additive
     * @param currentProjects - Current projects state
     * @param updatedProjects - Updated projects from WebSocket
     * @returns True if update is additive
     */
    isAdditive: (
      currentProjects: ProjectViewModel[],
      updatedProjects: ProjectViewModel[]
    ): boolean =>
      isUpdateAdditive(currentProjects, updatedProjects, selectedProject, selectedSession),
  };
};
