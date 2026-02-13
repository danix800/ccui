/**
 * ProjectUpdateStrategy utility for determining if project updates are additive or modifying
 * Helps protect active chat sessions from interference during WebSocket updates
 */

import type { ProjectViewModel, Session as DomainSession } from '../../shared/models';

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
  selectedSession: DomainSession | null;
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
  selectedSession: DomainSession | null
): boolean => {
  if (!selectedProject || !selectedSession) {
    // No active session to protect, allow all updates
    return true;
  }

  // Find the selected project in both current and updated data
  const currentSelectedProject = currentProjects?.find((p) => p.name === selectedProject.name);
  const updatedSelectedProject = updatedProjects?.find((p) => p.name === selectedProject.name);

  if (!currentSelectedProject || !updatedSelectedProject) {
    // Project structure changed significantly, not purely additive
    return false;
  }

  // Find the selected session in both current and updated project data
  const currentSelectedSession = currentSelectedProject.sessions?.find(
    (s) => s.session_id === selectedSession.session_id
  );
  const updatedSelectedSession = updatedSelectedProject.sessions?.find(
    (s) => s.session_id === selectedSession.session_id
  );

  if (!currentSelectedSession || !updatedSelectedSession) {
    // Selected session was deleted or significantly changed, not purely additive
    return false;
  }

  // Check if the selected session's content has changed (modification vs addition)
  // Compare key fields that would affect the loaded chat interface
  const sessionUnchanged =
    currentSelectedSession.session_id === updatedSelectedSession.session_id &&
    currentSelectedSession.created_at === updatedSelectedSession.created_at &&
    currentSelectedSession.updated_at === updatedSelectedSession.updated_at;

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
  selectedSession: DomainSession | null,
  activeSessions: Set<string>
): boolean => {
  // Check for two types of active sessions:
  // 1. Existing sessions: selectedSession.session_id exists in activeSessions
  // 2. New sessions: temporary "new-session-*" identifiers in activeSessions (before real session ID is received)
  return (
    (selectedSession && activeSessions.has(selectedSession.session_id)) ||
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
