/**
 * Persistent Query management for persistent sessions
 * Based on claude-code-acp-local-repo implementation
 */

import type { Query, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { SDKOptions } from '@server/claude-sdk/core';
import type { Pushable } from '@server/claude-sdk/utilities';

// Type definitions
export interface PersistentQueryWrapper {
  query: Query;
  input: Pushable<SDKUserMessage>;
  options: SDKOptions;
  createdAt: number;
  lastUsed: number;
  isActive: boolean;
  messageHandler: unknown | null;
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
  sdkOptions: SDKOptions
): PersistentQueryWrapper {
  const wrapper: PersistentQueryWrapper = {
    query: queryInstance,
    input: input,
    options: sdkOptions,
    createdAt: Date.now(),
    lastUsed: Date.now(),
    isActive: true,
    messageHandler: null, // Will be set by the message processing loop
  };

  persistentQueries.set(sessionKey, wrapper);
  resetQueryTimeout(sessionKey);

  console.log(`🔒 Created persistent Query for session: ${sessionKey}`);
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
 * Closes a persistent Query instance
 */
async function closePersistentQuery(sessionKey: string): Promise<void> {
  const wrapper = persistentQueries.get(sessionKey);

  if (wrapper) {
    console.log(`🔚 Closing persistent Query for session: ${sessionKey}`);

    // End the input stream
    if (wrapper.input && typeof wrapper.input.end === 'function') {
      wrapper.input.end();
    }

    // Close the query to terminate the CLI process
    try {
      const queryWithClose = wrapper.query as Query & { close?: () => void };
      if (typeof queryWithClose.close === 'function') {
        queryWithClose.close();
      }
    } catch {
      // Process may have already exited
    }

    wrapper.isActive = false;
  }

  persistentQueries.delete(sessionKey);

  if (queryTimeouts.has(sessionKey)) {
    clearTimeout(queryTimeouts.get(sessionKey)!);
    queryTimeouts.delete(sessionKey);
  }
}

/**
 * Closes all persistent Query instances
 * Call this during process shutdown to clean up persistent session connections
 */
async function closeAllPersistentQueries(): Promise<void> {
  console.log('🔚 Closing all persistent Query instances...');

  for (const key of persistentQueries.keys()) {
    await closePersistentQuery(key);
  }

  console.log('✅ All persistent Query instances closed');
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

/**
 * Finds a persistent query by session ID suffix
 * Persistent query keys are formatted as `${projectPath}-${sessionId}`
 */
function findPersistentQueryBySessionId(
  sessionId: string
): { key: string; wrapper: PersistentQueryWrapper } | null {
  for (const [key, wrapper] of persistentQueries.entries()) {
    if (key.endsWith(`-${sessionId}`)) {
      return { key, wrapper };
    }
  }
  return null;
}

export {
  getPersistentQuery,
  createPersistentQuery,
  resetQueryTimeout,
  closePersistentQuery,
  closeAllPersistentQueries,
  getPersistentQueryStats,
  findPersistentQueryBySessionId,
};
