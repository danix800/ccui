/**
 * Persistent Query management for persistent sessions
 * Based on claude-code-acp-local-repo implementation
 */

import { clearSessionInput } from '@server/claude-sdk/session-management';
import { createLogger } from '@server/utils/logger';

import type { Query, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { SDKOptions } from '@server/claude-sdk/core';
import type { Pushable } from '@server/claude-sdk/utilities';

const log = createLogger(import.meta.url);

// Type definitions
export interface PersistentQueryWrapper {
  query: Query;
  input: Pushable<SDKUserMessage>;
  options: SDKOptions;
  createdAt: number;
  lastUsed: number;
  isActive: boolean;
  messageHandler: unknown | null;
  /**
   * The app session id this wrapper is bound to (when known). Stored on the
   * wrapper so reap paths can clear `activeSessions[sid].input` without
   * needing the caller to thread the sid through every code path.
   */
  appSessionId?: string;
}

export interface PersistentQueryStats {
  activeQueries: number;
  queries: {
    key: string;
    isActive: boolean;
    createdAt: number;
    lastUsed: number;
    uptime: number;
    idleTime: number;
  }[];
}

// Persistent Query management for persistent sessions
const persistentQueries = new Map<string, PersistentQueryWrapper>();
const queryTimeouts = new Map<string, NodeJS.Timeout>();
const BROWSER_KEEP_ALIVE_MS =
  parseInt(process.env.BROWSER_SESSION_KEEP_ALIVE_MS || '300000', 10) || 300000; // 5 minutes

/**
 * Gets a persistent Query for persistent sessions
 */
function getPersistentQuery(sessionKey: string): PersistentQueryWrapper | null {
  return persistentQueries.get(sessionKey) || null;
}

/**
 * Creates or updates a persistent Query for persistent sessions
 */
function createPersistentQuery(
  sessionKey: string,
  queryInstance: Query,
  input: Pushable<SDKUserMessage>,
  sdkOptions: SDKOptions,
  appSessionId?: string
): PersistentQueryWrapper {
  const wrapper: PersistentQueryWrapper = {
    query: queryInstance,
    input: input,
    options: sdkOptions,
    createdAt: Date.now(),
    lastUsed: Date.now(),
    isActive: true,
    messageHandler: null, // Will be set by the message processing loop
    appSessionId,
  };

  persistentQueries.set(sessionKey, wrapper);
  resetQueryTimeout(sessionKey);

  log.info(`Created persistent Query for session: ${sessionKey}`);
  return wrapper;
}

/**
 * Resets the timeout for a persistent Query
 */
function resetQueryTimeout(sessionKey: string): void {
  if (queryTimeouts.has(sessionKey)) {
    clearTimeout(queryTimeouts.get(sessionKey));
  }

  const timeout = setTimeout(() => {
    closePersistentQuery(sessionKey);
  }, BROWSER_KEEP_ALIVE_MS);

  queryTimeouts.set(sessionKey, timeout);
}

/**
 * Suspends the idle timeout for a persistent Query without closing it.
 * Use this when entering a human-interactive wait (permission approval,
 * AskUserQuestion) where the wait duration is unbounded and should NOT
 * count towards the idle timeout.
 *
 * Call resumeQueryTimeout() when the wait ends to restart the idle timer.
 */
function suspendQueryTimeout(sessionKey: string): void {
  if (queryTimeouts.has(sessionKey)) {
    clearTimeout(queryTimeouts.get(sessionKey)!);
    queryTimeouts.delete(sessionKey);
    log.debug(`Suspended idle timeout for ${sessionKey}`);
  }
}

/**
 * Resumes the idle timeout after a human-interactive wait ends.
 * Equivalent to resetQueryTimeout — starts a fresh idle timer.
 */
function resumeQueryTimeout(sessionKey: string): void {
  resetQueryTimeout(sessionKey);
  log.debug(`Resumed idle timeout for ${sessionKey}`);
}

/**
 * Renames a persistent Query entry from one session key to another.
 * Used when a new session's real session ID arrives and the query needs
 * to be moved from the temporary key (e.g. {cwd}-new-{timestamp}) to
 * the real key ({cwd}-{sessionId}).
 *
 * If `newAppSessionId` is provided, the wrapper's stored appSessionId is
 * updated so subsequent reap paths can clear the right activeSessions entry.
 */
function renamePersistentQuery(oldKey: string, newKey: string, newAppSessionId?: string): void {
  const wrapper = persistentQueries.get(oldKey);
  if (!wrapper) {
    log.debug(`renamePersistentQuery: no entry found for old key ${oldKey}`);
    return;
  }

  if (newAppSessionId) {
    wrapper.appSessionId = newAppSessionId;
  }

  // Move the wrapper to the new key
  persistentQueries.delete(oldKey);
  persistentQueries.set(newKey, wrapper);

  // Clear the old timeout and reset under the new key
  if (queryTimeouts.has(oldKey)) {
    clearTimeout(queryTimeouts.get(oldKey)!);
    queryTimeouts.delete(oldKey);
  }
  resetQueryTimeout(newKey);

  log.info(`Renamed persistent Query: ${oldKey} -> ${newKey}`);
}

/**
 * Closes a persistent Query instance.
 *
 * Also clears `activeSessions[appSessionId].input` so a sibling Generator's
 * orchestrator.sendMessage() cannot push into a dead Pushable after this
 * query is reaped. The appSessionId is read from the wrapper (set by
 * createPersistentQuery / renamePersistentQuery); pass `sessionId` to
 * override when the caller already knows it.
 */
async function closePersistentQuery(sessionKey: string, sessionId?: string): Promise<void> {
  const wrapper = persistentQueries.get(sessionKey);
  const appSessionId = sessionId ?? wrapper?.appSessionId;

  if (wrapper) {
    log.info(`Closing persistent Query for session: ${sessionKey}`);

    // End the input stream
    if (wrapper.input && typeof wrapper.input.end === 'function') {
      wrapper.input.end();
    }

    wrapper.isActive = false;
  }

  persistentQueries.delete(sessionKey);

  if (queryTimeouts.has(sessionKey)) {
    clearTimeout(queryTimeouts.get(sessionKey)!);
    queryTimeouts.delete(sessionKey);
  }

  // Drop the activeSessions input pointer for this session — otherwise
  // cross-session writers (e.g. PGE Planner notification via send_msg)
  // would push into the now-dead Pushable and deadlock.
  if (appSessionId) {
    clearSessionInput(appSessionId);
  }
}

/**
 * Closes all persistent Query instances
 * Call this during process shutdown to clean up persistent session connections
 */
async function closeAllPersistentQueries(): Promise<void> {
  log.info('Closing all persistent Query instances...');

  for (const key of persistentQueries.keys()) {
    await closePersistentQuery(key);
  }

  log.info('All persistent Query instances closed');
}

/**
 * Gets statistics about persistent queries
 */
function getPersistentQueryStats(): PersistentQueryStats {
  const stats: PersistentQueryStats = {
    activeQueries: persistentQueries.size,
    queries: [],
  };

  for (const [key, wrapper] of persistentQueries.entries()) {
    stats.queries.push({
      key: key,
      isActive: wrapper.isActive,
      createdAt: wrapper.createdAt,
      lastUsed: wrapper.lastUsed,
      uptime: Date.now() - wrapper.createdAt,
      idleTime: Date.now() - wrapper.lastUsed,
    });
  }

  return stats;
}

export {
  getPersistentQuery,
  createPersistentQuery,
  renamePersistentQuery,
  resetQueryTimeout,
  suspendQueryTimeout,
  resumeQueryTimeout,
  closePersistentQuery,
  closeAllPersistentQueries,
  getPersistentQueryStats,
};
