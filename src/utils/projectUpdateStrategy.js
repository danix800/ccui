/**
 * ProjectUpdateStrategy utility for determining if project updates are additive or modifying
 * Helps protect active chat sessions from interference during WebSocket updates
 */

/**
 * Determine if an update is purely additive (new sessions/projects)
 * vs modifying existing selected items that would interfere with active conversations
 *
 * @param {Array} currentProjects - Current projects state
 * @param {Array} updatedProjects - Updated projects from WebSocket
 * @param {object|null} selectedProject - Currently selected project
 * @param {object|null} selectedSession - Currently selected session
 * @returns {boolean} True if update is purely additive, false if it modifies existing items
 */
export const isUpdateAdditive = (currentProjects, updatedProjects, selectedProject, selectedSession) => {
  if (!selectedProject || !selectedSession) {
    // No active session to protect, allow all updates
    return true;
  }

  // Find the selected project in both current and updated data
  const currentSelectedProject = currentProjects?.find(p => p.name === selectedProject.name);
  const updatedSelectedProject = updatedProjects?.find(p => p.name === selectedProject.name);

  if (!currentSelectedProject || !updatedSelectedProject) {
    // Project structure changed significantly, not purely additive
    return false;
  }

  // Find the selected session in both current and updated project data
  const currentSelectedSession = currentSelectedProject.sessions?.find(s => s.id === selectedSession.id);
  const updatedSelectedSession = updatedSelectedProject.sessions?.find(s => s.id === selectedSession.id);

  if (!currentSelectedSession || !updatedSelectedSession) {
    // Selected session was deleted or significantly changed, not purely additive
    return false;
  }

  // Check if the selected session's content has changed (modification vs addition)
  // Compare key fields that would affect the loaded chat interface
  const sessionUnchanged =
    currentSelectedSession.id === updatedSelectedSession.id &&
    currentSelectedSession.title === updatedSelectedSession.title &&
    currentSelectedSession.created_at === updatedSelectedSession.created_at &&
    currentSelectedSession.updated_at === updatedSelectedSession.updated_at;

  // This is considered additive if the selected session is unchanged
  // (new sessions may have been added elsewhere, but active session is protected)
  return sessionUnchanged;
};

/**
 * Check if there's an active session that needs protection
 * @param {object|null} selectedSession - Currently selected session
 * @param {Set} activeSessions - Set of active session IDs
 * @returns {boolean} True if there's an active session
 */
export const hasActiveSession = (selectedSession, activeSessions) => {
  // Check for two types of active sessions:
  // 1. Existing sessions: selectedSession.id exists in activeSessions
  // 2. New sessions: temporary "new-session-*" identifiers in activeSessions (before real session ID is received)
  return (selectedSession && activeSessions.has(selectedSession.id)) ||
         (activeSessions.size > 0 && Array.from(activeSessions).some(id => id.startsWith('new-session-')));
};

/**
 * Create an update strategy for protecting active sessions
 * @param {object} options - Configuration options
 * @param {object|null} options.selectedProject - Currently selected project
 * @param {object|null} options.selectedSession - Currently selected session
 * @param {Set} options.activeSessions - Set of active session IDs
 * @returns {object} Update strategy methods
 */
export const createUpdateStrategy = ({ selectedProject, selectedSession, activeSessions }) => {
  return {
    /**
     * Check if update should be allowed based on session protection rules
     * @param {Array} currentProjects - Current projects state
     * @param {Array} updatedProjects - Updated projects from WebSocket
     * @returns {{ shouldUpdate: boolean, reason?: string }} Update decision
     */
    shouldAllowUpdate: (currentProjects, updatedProjects) => {
      const hasActive = hasActiveSession(selectedSession, activeSessions);

      if (!hasActive) {
        return { shouldUpdate: true };
      }

      const isAdditive = isUpdateAdditive(currentProjects, updatedProjects, selectedProject, selectedSession);

      if (!isAdditive) {
        return {
          shouldUpdate: false,
          reason: 'Update would modify existing selected session/project'
        };
      }

      return { shouldUpdate: true };
    },

    /**
     * Check if there's an active session
     * @returns {boolean}
     */
    hasActiveSession: () => hasActiveSession(selectedSession, activeSessions),

    /**
     * Check if update is additive
     * @param {Array} currentProjects - Current projects state
     * @param {Array} updatedProjects - Updated projects from WebSocket
     * @returns {boolean}
     */
    isAdditive: (currentProjects, updatedProjects) =>
      isUpdateAdditive(currentProjects, updatedProjects, selectedProject, selectedSession)
  };
};