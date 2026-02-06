/**
 * Session management functions
 */

// Session tracking: Map of session IDs to active query instances
const activeSessions = new Map();

/**
 * Adds a session to the active sessions map
 * @param {string} sessionId - Session identifier
 * @param {Object} queryInstance - SDK query instance
 * @param {Array<string>} tempImagePaths - Temp image file paths for cleanup
 * @param {string} tempDir - Temp directory for cleanup
 * @param {string} projectPath - Project path for the session
 * @param {string} lastUserInput - The user's command/input for this session
 * @param {Object} permissionPolicy - The permission policy for this session
 */
function addSession(sessionId, queryInstance, tempImagePaths = [], tempDir = null, projectPath = null, lastUserInput = null, permissionPolicy = null) {
  console.log(`[addSession] Storing session ${sessionId} with permissionPolicy:`, JSON.stringify(permissionPolicy));
  activeSessions.set(sessionId, {
    instance: queryInstance,
    startTime: Date.now(),
    status: 'running',
    tempImagePaths,
    tempDir,
    projectPath,
    lastUserInput,
    permissionPolicy
  });
}

/**
 * Updates the status of an active session
 * @param {string} sessionId - Session identifier
 * @param {string} status - New status ('running', 'waiting_input', 'completed', 'failed')
 * @param {string} lastUserInput - Optional: update the last user input
 */
function updateSessionStatus(sessionId, status, lastUserInput = null) {
  const session = activeSessions.get(sessionId);
  if (session) {
    session.status = status;
    if (lastUserInput !== null) {
      session.lastUserInput = lastUserInput;
    }
  }
}

/**
 * Removes a session from the active sessions map
 * @param {string} sessionId - Session identifier
 */
function removeSession(sessionId) {
  console.log(`[removeSession] Removing session ${sessionId}`);
  activeSessions.delete(sessionId);
}

/**
 * Updates session status and schedules delayed removal
 * This allows the frontend to see the final status (completed/failed) before cleanup
 * @param {string} sessionId - Session identifier
 * @param {string} finalStatus - Final status ('completed' or 'failed')
 * @param {number} delayMs - Delay before removal in milliseconds (default: 0 = don't auto-remove)
 * @param {string} summary - Optional summary of what the session accomplished
 */
function scheduleSessionRemoval(sessionId, finalStatus, delayMs = 0, summary = null) {
  const session = activeSessions.get(sessionId);
  if (session) {
    session.status = finalStatus;
    session.completedAt = Date.now();
    if (summary) {
      session.summary = summary;
    }
    // If delayMs > 0, auto-remove after delay; otherwise wait for manual acknowledgment
    if (delayMs > 0) {
      setTimeout(() => {
        // Only remove if status hasn't changed (e.g., session wasn't resumed)
        const currentSession = activeSessions.get(sessionId);
        if (currentSession && currentSession.status === finalStatus) {
          removeSession(sessionId);
        }
      }, delayMs);
    }
  }
}

/**
 * Acknowledges a completed/failed session and removes it from active sessions
 * Called when user views the session after completion
 * @param {string} sessionId - Session identifier
 * @returns {boolean} True if session was acknowledged and removed
 */
function acknowledgeSessionCompletion(sessionId) {
  const session = activeSessions.get(sessionId);
  if (session && (session.status === 'completed' || session.status === 'failed')) {
    removeSession(sessionId);
    return true;
  }
  return false;
}

/**
 * Gets a session from the active sessions map
 * @param {string} sessionId - Session identifier
 * @returns {Object|undefined} Session data or undefined
 */
function getSession(sessionId) {
  return activeSessions.get(sessionId);
}

/**
 * Sets a summary for a session (used when session completes)
 * @param {string} sessionId - Session identifier
 * @param {string} summary - Summary of what the session accomplished
 * @returns {boolean} True if session was found and updated
 */
function setSessionSummary(sessionId, summary) {
  const session = activeSessions.get(sessionId);
  if (session) {
    session.summary = summary;
    return true;
  }
  return false;
}

/**
 * Gets the permissionPolicy for a session
 * @param {string} sessionId - Session identifier
 * @returns {Object|null} Permission policy or null if not found
 */
function getSessionPermissionPolicy(sessionId) {
  const session = activeSessions.get(sessionId);
  console.log(`[getSessionPermissionPolicy] Session ${sessionId}:`, session ? JSON.stringify(session.permissionPolicy) : 'NOT FOUND');
  return session?.permissionPolicy || null;
}

/**
 * Gets all active session IDs
 * @returns {Array<string>} Array of active session IDs
 */
function getAllSessions() {
  return Array.from(activeSessions.keys());
}

/**
 * Checks if an SDK session is currently active
 * @param {string} sessionId - Session identifier
 * @returns {boolean} True if session is active
 */
function isClaudeSDKSessionActive(sessionId) {
  const session = getSession(sessionId);
  // Check for 'running' status (session is actively processing)
  // Also check 'waiting_input' for sessions waiting for permission approval
  return session && (session.status === 'running' || session.status === 'waiting_input');
}

/**
 * Gets all active SDK session IDs
 * @returns {Array<string>} Array of active session IDs
 */
function getActiveClaudeSDKSessions() {
  const sessions = [];
  for (const [sessionId, sessionData] of activeSessions) {
    sessions.push({
      sessionId,
      status: sessionData.status || 'active',
      startTime: sessionData.startTime,
      projectPath: sessionData.projectPath,
      lastUserInput: sessionData.lastUserInput || null
    });
  }
  return sessions;
}

export {
  addSession,
  updateSessionStatus,
  removeSession,
  scheduleSessionRemoval,
  acknowledgeSessionCompletion,
  getSession,
  setSessionSummary,
  getSessionPermissionPolicy,
  getAllSessions,
  isClaudeSDKSessionActive,
  getActiveClaudeSDKSessions
};