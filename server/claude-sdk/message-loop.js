/**
 * Message processing loops for Claude SDK
 * Handles both persistent and regular query iteration
 */

import { transformMessage, extractTokenBudget } from './message-handling.js';
import {
  addSession,
  updateSessionStatus,
  scheduleSessionRemoval
} from './session-management.js';
import { resetQueryTimeout } from './persistent-queries.js';

/**
 * Sends a transformed message to the WebSocket client
 * @param {Object} ws - WebSocket connection
 * @param {Object} message - Raw message from query
 * @param {string|null} sessionId - Session identifier
 */
function sendTransformedMessage(ws, message, sessionId) {
  const transformedMessage = transformMessage(message);
  ws.send({
    type: 'claude-response',
    data: transformedMessage,
    sessionId: sessionId || null
  });
}

/**
 * Handles token budget extraction and sending
 * @param {Object} ws - WebSocket connection
 * @param {Object} message - Result message from query
 * @param {string|null} sessionId - Session identifier
 */
function handleTokenBudget(ws, message, sessionId) {
  const tokenBudget = extractTokenBudget(message);
  if (tokenBudget) {
    console.log('Token budget from modelUsage:', tokenBudget);
    ws.send({
      type: 'token-budget',
      data: tokenBudget,
      sessionId: sessionId || null
    });
  }
}

/**
 * Handles session ID capture from first message
 * @param {Object} params - Parameters
 * @param {Object} params.message - Message containing session_id
 * @param {Object} params.ws - WebSocket connection
 * @param {Object} params.queryInstance - Query instance
 * @param {Object} params.options - Query options
 * @param {string} params.finalCommand - Final command string
 * @param {boolean} params.sessionCreatedSent - Whether session-created was sent
 * @param {string[]} params.tempImagePaths - Temporary image paths
 * @param {string|null} params.tempDir - Temporary directory
 * @returns {Object} Updated state { capturedSessionId, sessionCreatedSent }
 */
function handleSessionCapture({
  message,
  ws,
  queryInstance,
  options,
  finalCommand,
  sessionId,
  capturedSessionId,
  sessionCreatedSent,
  tempImagePaths,
  tempDir
}) {
  if (!message.session_id || capturedSessionId) {
    return { capturedSessionId, sessionCreatedSent };
  }

  const newCapturedSessionId = message.session_id;
  addSession(
    newCapturedSessionId,
    queryInstance,
    tempImagePaths,
    tempDir,
    options.cwd,
    finalCommand,
    options.permissionPolicy
  );

  if (ws.setSessionId && typeof ws.setSessionId === 'function') {
    ws.setSessionId(newCapturedSessionId);
  }

  let newSessionCreatedSent = sessionCreatedSent;
  if (!sessionId && !sessionCreatedSent) {
    newSessionCreatedSent = true;
    ws.send({
      type: 'session-created',
      sessionId: newCapturedSessionId
    });
  }

  return {
    capturedSessionId: newCapturedSessionId,
    sessionCreatedSent: newSessionCreatedSent
  };
}

/**
 * Processes a single message from the query stream
 * @param {Object} params - Parameters
 * @param {Object} params.message - Message from query
 * @param {Object} params.ws - WebSocket connection
 * @param {Object} params.queryInstance - Query instance
 * @param {Object} params.options - Query options
 * @param {string} params.finalCommand - Final command string
 * @param {string|null} params.sessionId - Original session ID
 * @param {string|null} params.capturedSessionId - Captured session ID
 * @param {boolean} params.sessionCreatedSent - Whether session-created was sent
 * @param {string[]} params.tempImagePaths - Temporary image paths
 * @param {string|null} params.tempDir - Temporary directory
 * @param {boolean} params.isPersistent - Whether this is a persistent query
 * @returns {Object} { capturedSessionId, sessionCreatedSent, shouldBreak }
 */
function processMessage({
  message,
  ws,
  queryInstance,
  options,
  finalCommand,
  sessionId,
  capturedSessionId,
  sessionCreatedSent,
  tempImagePaths,
  tempDir,
  isPersistent
}) {
  // Handle session capture
  const sessionState = handleSessionCapture({
    message,
    ws,
    queryInstance,
    options,
    finalCommand,
    sessionId,
    capturedSessionId,
    sessionCreatedSent,
    tempImagePaths,
    tempDir
  });

  const currentSessionId = sessionState.capturedSessionId || sessionId;

  // Send transformed message
  sendTransformedMessage(ws, message, currentSessionId);

  // Handle result messages
  let shouldBreak = false;
  if (message.type === 'result') {
    handleTokenBudget(ws, message, currentSessionId);

    if (isPersistent) {
      // For persistent queries, result means this turn is complete
      // but we keep the Query alive for next messages
      console.log('📍 Result received - turn complete, keeping Query alive');
      shouldBreak = true;
    }
  }

  return {
    capturedSessionId: sessionState.capturedSessionId,
    sessionCreatedSent: sessionState.sessionCreatedSent,
    shouldBreak
  };
}

/**
 * Runs the message processing loop for persistent queries
 * Uses manual iteration to avoid auto-cleanup
 *
 * @param {Object} params - Parameters
 * @param {Object} params.queryInstance - Query async iterator
 * @param {Object} params.ws - WebSocket connection
 * @param {Object} params.options - Query options
 * @param {string} params.finalCommand - Final command string
 * @param {string|null} params.sessionId - Original session ID from options
 * @param {string|null} params.capturedSessionId - Initially captured session ID
 * @param {boolean} params.sessionCreatedSent - Whether session-created was sent
 * @param {string[]} params.tempImagePaths - Temporary image paths
 * @param {string|null} params.tempDir - Temporary directory
 * @param {Object|null} params.persistentWrapper - Persistent query wrapper
 * @param {string|null} params.tempSessionKey - Temporary session key for remapping
 * @returns {Promise<Object>} { capturedSessionId, sessionCreatedSent, loopCompleted }
 */
export async function runPersistentMessageLoop({
  queryInstance,
  ws,
  options,
  finalCommand,
  sessionId,
  capturedSessionId,
  sessionCreatedSent,
  tempImagePaths,
  tempDir,
  persistentWrapper,
  tempSessionKey
}) {
  console.log('🔄 Using manual iteration for persistent Query');

  let currentCapturedSessionId = capturedSessionId;
  let currentSessionCreatedSent = sessionCreatedSent;
  let loopCompleted = false;

  while (true) {
    const { value: message, done } = await queryInstance.next();

    if (done || !message) {
      console.log('📍 Query iteration done or no message');
      loopCompleted = true;
      break;
    }

    const result = processMessage({
      message,
      ws,
      queryInstance,
      options,
      finalCommand,
      sessionId,
      capturedSessionId: currentCapturedSessionId,
      sessionCreatedSent: currentSessionCreatedSent,
      tempImagePaths,
      tempDir,
      isPersistent: true
    });

    currentCapturedSessionId = result.capturedSessionId;
    currentSessionCreatedSent = result.sessionCreatedSent;

    // Remap persistent Query from temporary key to real sessionId if needed
    if (tempSessionKey && result.capturedSessionId && !capturedSessionId) {
      const realSessionKey = `${options.cwd || 'global'}-${result.capturedSessionId}`;
      console.log(`🔄 Remapping persistent Query from ${tempSessionKey} to ${realSessionKey}`);
      // Note: The actual remapping would need to be handled in persistent-queries.js
    }

    if (result.shouldBreak) {
      loopCompleted = true;
      break;
    }
  }

  return {
    capturedSessionId: currentCapturedSessionId,
    sessionCreatedSent: currentSessionCreatedSent,
    loopCompleted
  };
}

/**
 * Runs the message processing loop for regular (non-persistent) queries
 * Uses standard for-await iteration
 *
 * @param {Object} params - Parameters
 * @param {Object} params.queryInstance - Query async iterator
 * @param {Object} params.ws - WebSocket connection
 * @param {Object} params.options - Query options
 * @param {string} params.finalCommand - Final command string
 * @param {string|null} params.sessionId - Original session ID from options
 * @param {string|null} params.capturedSessionId - Initially captured session ID
 * @param {boolean} params.sessionCreatedSent - Whether session-created was sent
 * @param {string[]} params.tempImagePaths - Temporary image paths
 * @param {string|null} params.tempDir - Temporary directory
 * @returns {Promise<Object>} { capturedSessionId, sessionCreatedSent, loopCompleted }
 */
export async function runRegularMessageLoop({
  queryInstance,
  ws,
  options,
  finalCommand,
  sessionId,
  capturedSessionId,
  sessionCreatedSent,
  tempImagePaths,
  tempDir
}) {
  let currentCapturedSessionId = capturedSessionId;
  let currentSessionCreatedSent = sessionCreatedSent;

  for await (const message of queryInstance) {
    const result = processMessage({
      message,
      ws,
      queryInstance,
      options,
      finalCommand,
      sessionId,
      capturedSessionId: currentCapturedSessionId,
      sessionCreatedSent: currentSessionCreatedSent,
      tempImagePaths,
      tempDir,
      isPersistent: false
    });

    currentCapturedSessionId = result.capturedSessionId;
    currentSessionCreatedSent = result.sessionCreatedSent;
  }

  return {
    capturedSessionId: currentCapturedSessionId,
    sessionCreatedSent: currentSessionCreatedSent,
    loopCompleted: true
  };
}

/**
 * Handles completion logic for both persistent and regular queries
 *
 * @param {Object} params - Parameters
 * @param {boolean} params.isPersistent - Whether this is a persistent query
 * @param {Object|null} params.persistentWrapper - Persistent query wrapper
 * @param {string|null} params.capturedSessionId - Captured session ID
 * @param {string|null} params.sessionId - Original session ID
 * @param {Object} params.options - Query options
 */
export function handleQueryCompletion({
  isPersistent,
  persistentWrapper,
  capturedSessionId,
  sessionId,
  options
}) {
  if (isPersistent && persistentWrapper) {
    // For persistent queries, don't cleanup - just reset timeout
    console.log(`🔒 Keeping persistent Query alive for browser MCP`);
    const sessionKey = `${options.cwd || 'global'}-${sessionId}`;
    resetQueryTimeout(sessionKey);

    // Mark session as completed but don't remove
    if (capturedSessionId) {
      updateSessionStatus(capturedSessionId, 'completed');
    }
  } else {
    // Mark session as completed and schedule delayed cleanup
    // This allows frontend to see 'completed' status before removal
    if (capturedSessionId) {
      scheduleSessionRemoval(capturedSessionId, 'completed');
    }
  }
}

/**
 * Handles error completion logic
 *
 * @param {Object} params - Parameters
 * @param {boolean} params.isPersistent - Whether this is a persistent query
 * @param {string|null} params.capturedSessionId - Captured session ID
 * @param {string|null} params.sessionId - Original session ID
 * @param {Object} params.options - Query options
 */
export function handleQueryError({
  isPersistent,
  capturedSessionId,
  sessionId,
  options
}) {
  if (isPersistent) {
    // For persistent queries, keep them alive even after error
    console.log(`🔒 Error occurred, but keeping persistent Query alive for browser MCP`);
    const sessionKey = `${options.cwd || 'global'}-${sessionId}`;
    resetQueryTimeout(sessionKey);

    // Mark session as failed but don't remove
    if (capturedSessionId) {
      updateSessionStatus(capturedSessionId, 'failed');
    }
  } else {
    // Mark session as failed and schedule delayed cleanup
    // This allows frontend to see 'failed' status before removal
    if (capturedSessionId) {
      scheduleSessionRemoval(capturedSessionId, 'failed');
    }
  }
}
