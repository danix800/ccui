/**
 * Persistent Query management for browser MCPs
 * Based on claude-code-acp-local-repo implementation
 */

// Persistent Query management for browser MCPs
const persistentQueries = new Map();
const queryTimeouts = new Map();
const BROWSER_KEEP_ALIVE_MS = parseInt(process.env.BROWSER_SESSION_KEEP_ALIVE_MS, 10) || 300000; // 5 minutes

/**
 * Gets a persistent Query for browser MCPs
 * @param {string} sessionKey - Session identifier
 * @returns {Object|null} Persistent Query wrapper or null
 */
function getPersistentQuery(sessionKey) {
  return persistentQueries.get(sessionKey);
}

/**
 * Creates or updates a persistent Query for browser MCPs
 * @param {string} sessionKey - Session identifier
 * @param {Object} queryInstance - Query instance from SDK
 * @param {Pushable} input - Pushable input stream
 * @param {Object} sdkOptions - SDK options
 */
function createPersistentQuery(sessionKey, queryInstance, input, sdkOptions) {
  const wrapper = {
    query: queryInstance,
    input: input,
    options: sdkOptions,
    createdAt: Date.now(),
    lastUsed: Date.now(),
    isActive: true,
    messageHandler: null // Will be set by the message processing loop
  };

  persistentQueries.set(sessionKey, wrapper);
  resetQueryTimeout(sessionKey);

  console.log(`🔒 Created persistent Query for browser MCP session: ${sessionKey}`);
  return wrapper;
}

/**
 * Resets the timeout for a persistent Query
 * @param {string} sessionKey - Session identifier
 */
function resetQueryTimeout(sessionKey) {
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
 * @param {string} sessionKey - Session identifier
 */
async function closePersistentQuery(sessionKey) {
  const wrapper = persistentQueries.get(sessionKey);

  if (wrapper) {
    console.log(`🔚 Closing persistent Query for session: ${sessionKey}`);

    // End the input stream
    if (wrapper.input && typeof wrapper.input.end === 'function') {
      wrapper.input.end();
    }

    wrapper.isActive = false;
  }

  persistentQueries.delete(sessionKey);

  if (queryTimeouts.has(sessionKey)) {
    clearTimeout(queryTimeouts.get(sessionKey));
    queryTimeouts.delete(sessionKey);
  }
}

/**
 * Closes all persistent Query instances
 * Call this during process shutdown to clean up browser MCP connections
 */
async function closeAllPersistentQueries() {
  console.log('🔚 Closing all persistent Query instances...');

  for (const key of persistentQueries.keys()) {
    await closePersistentQuery(key);
  }

  console.log('✅ All persistent Query instances closed');
}

/**
 * Gets statistics about persistent queries
 * @returns {Object} Stats about persistent queries
 */
function getPersistentQueryStats() {
  const stats = {
    activeQueries: persistentQueries.size,
    queries: []
  };

  for (const [key, wrapper] of persistentQueries.entries()) {
    stats.queries.push({
      key: key,
      isActive: wrapper.isActive,
      createdAt: wrapper.createdAt,
      lastUsed: wrapper.lastUsed,
      uptime: Date.now() - wrapper.createdAt,
      idleTime: Date.now() - wrapper.lastUsed
    });
  }

  return stats;
}

export {
  getPersistentQuery,
  createPersistentQuery,
  resetQueryTimeout,
  closePersistentQuery,
  closeAllPersistentQueries,
  getPersistentQueryStats
};