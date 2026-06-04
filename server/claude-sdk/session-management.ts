/**
 * Session management functions
 */

import { createLogger } from '@server/utils/logger';

import type { PermissionPolicy } from '@server/claude-sdk/core';
import type { SDKUserMessage } from '@server/claude-sdk/message-handling';
import type { Pushable } from '@server/claude-sdk/utilities';

const log = createLogger(import.meta.url);

// Type definitions
export interface QueryInstance {
  interrupt: () => Promise<void>;
  close: () => void;
  transport?: {
    ready?: boolean;
    child?: {
      killed?: boolean;
      exitCode?: number | null;
      kill?: (signal: string) => boolean;
    };
  };
}

export interface SessionData {
  instance: QueryInstance;
  startTime: number;
  status: 'running' | 'waiting_input' | 'completed' | 'failed';
  aborted: boolean;
  tempImagePaths: string[];
  tempDir: string | null;
  projectPath: string | null;
  lastUserInput: string | null;
  permissionPolicy: PermissionPolicy | null;
  input?: Pushable<SDKUserMessage>;
  completedAt?: number;
  summary?: string;
}

export interface ActiveSessionInfo {
  sessionId: string;
  status: string;
  startTime: number;
  projectPath: string | null;
  lastUserInput: string | null;
}

// Session tracking: Map of session IDs to active query instances
const activeSessions = new Map<string, SessionData>();

/**
 * Adds a session to the active sessions map
 */
function addSession(
  sessionId: string,
  queryInstance: QueryInstance,
  tempImagePaths: string[] = [],
  tempDir: string | null = null,
  projectPath: string | null = null,
  lastUserInput: string | null = null,
  permissionPolicy: PermissionPolicy | null = null,
  input?: Pushable<SDKUserMessage>
): void {
  activeSessions.set(sessionId, {
    instance: queryInstance,
    startTime: Date.now(),
    status: 'running',
    aborted: false,
    tempImagePaths,
    tempDir,
    projectPath,
    lastUserInput,
    permissionPolicy,
    input,
  });
}

/**
 * Updates the status of an active session
 */
function updateSessionStatus(
  sessionId: string,
  status: SessionData['status'],
  lastUserInput: string | null = null
): void {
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
 */
function removeSession(sessionId: string): void {
  log.debug(`Removing session ${sessionId}`);
  activeSessions.delete(sessionId);
}

/**
 * Updates session status and schedules delayed removal
 * This allows the frontend to see the final status (completed/failed) before cleanup.
 * Sessions are always auto-removed after `delayMs` (default 30s) to prevent
 * indefinite accumulation in the activeSessions Map.
 */
function scheduleSessionRemoval(
  sessionId: string,
  finalStatus: 'completed' | 'failed',
  delayMs: number = 30000,
  summary: string | null = null
): void {
  const session = activeSessions.get(sessionId);
  if (session) {
    session.status = finalStatus;
    session.completedAt = Date.now();
    if (summary) {
      session.summary = summary;
    }
    // Always schedule removal to prevent memory leaks.
    // Use a minimum of 5s to ensure the frontend can read the final status.
    const effectiveDelay = Math.max(delayMs, 5000);
    setTimeout(() => {
      // Only remove if status hasn't changed (e.g., session wasn't resumed)
      const currentSession = activeSessions.get(sessionId);
      if (currentSession && currentSession.status === finalStatus) {
        removeSession(sessionId);
      }
    }, effectiveDelay);
  }
}

/**
 * Acknowledges a completed/failed session and removes it from active sessions
 * Called when user views the session after completion
 */
function acknowledgeSessionCompletion(sessionId: string): boolean {
  const session = activeSessions.get(sessionId);
  if (session && (session.status === 'completed' || session.status === 'failed')) {
    removeSession(sessionId);
    return true;
  }
  return false;
}

/**
 * Gets a session from the active sessions map
 */
function getSession(sessionId: string): SessionData | undefined {
  return activeSessions.get(sessionId);
}

/**
 * Sets a summary for a session (used when session completes)
 */
function setSessionSummary(sessionId: string, summary: string): boolean {
  const session = activeSessions.get(sessionId);
  if (session) {
    session.summary = summary;
    return true;
  }
  return false;
}

/**
 * Gets the permissionPolicy for a session
 */
function getSessionPermissionPolicy(sessionId: string): PermissionPolicy | null {
  const session = activeSessions.get(sessionId);
  log.debug(
    `getSessionPermissionPolicy Session ${sessionId}: ${session ? JSON.stringify(session.permissionPolicy) : 'NOT FOUND'}`
  );
  return session?.permissionPolicy || null;
}

/**
 * Gets the Pushable input stream for a session (if available)
 */
function getSessionInput(sessionId: string): Pushable<SDKUserMessage> | undefined {
  const session = activeSessions.get(sessionId);
  return session?.input;
}

/**
 * Clears the Pushable input reference for a session WITHOUT removing the
 * session record. Call this when the persistent SDK query backing this
 * session is reaped — the session row stays so the UI can read status, but
 * the input pointer must not be handed out to writers (it would push into a
 * dead queue with no consumer).
 */
function clearSessionInput(sessionId: string): void {
  const session = activeSessions.get(sessionId);
  if (session && session.input) {
    log.debug(`Clearing stale input reference for session ${sessionId}`);
    session.input = undefined;
  }
}

/**
 * Gets all active session IDs
 */
function getAllSessions(): string[] {
  return Array.from(activeSessions.keys());
}

/**
 * Checks if a session has been aborted
 */
function isSessionAborted(sessionId: string): boolean {
  const session = activeSessions.get(sessionId);
  return session?.aborted === true;
}

/**
 * Marks a session as aborted to stop the message loop from sending further messages
 */
function markSessionAborted(sessionId: string): void {
  const session = activeSessions.get(sessionId);
  if (session) {
    session.aborted = true;
  }
}

/**
 * Checks if an SDK session is currently active
 */
function isClaudeSDKSessionActive(sessionId: string): boolean {
  const session = getSession(sessionId);
  // Only 'running' means the session is actively processing a turn.
  // 'completed' for persistent queries means the turn finished — not actively processing.
  return session ? session.status === 'running' : false;
}

/**
 * Gets all active SDK session IDs
 */
function getActiveClaudeSDKSessions(): ActiveSessionInfo[] {
  const sessions: ActiveSessionInfo[] = [];
  for (const [sessionId, sessionData] of activeSessions) {
    sessions.push({
      sessionId,
      status: sessionData.status || 'active',
      startTime: sessionData.startTime,
      projectPath: sessionData.projectPath,
      lastUserInput: sessionData.lastUserInput || null,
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
  getSessionInput,
  clearSessionInput,
  getAllSessions,
  isClaudeSDKSessionActive,
  isSessionAborted,
  markSessionAborted,
  getActiveClaudeSDKSessions,
};
