/**
 * Stream handling for Claude SDK queries
 * Handles query creation and input stream management
 */

import { query } from '@anthropic-ai/claude-agent-sdk';
import { Pushable } from './utilities.js';
import { textToSDKUserMessage } from './message-handling.js';
import {
  getPersistentQuery,
  createPersistentQuery,
  resetQueryTimeout
} from './persistent-queries.js';

/**
 * Creates a regular (non-persistent) query instance
 *
 * @param {Object} params - Parameters
 * @param {string} params.finalCommand - The command/prompt to send
 * @param {Array} params.imageContentBlocks - Image content blocks (if any)
 * @param {Object} params.sdkOptions - SDK options
 * @returns {Object} Query instance
 */
export function createRegularQuery({ finalCommand, imageContentBlocks, sdkOptions }) {
  console.log('🔍 Creating regular query instance (non-browser MCP)');

  // If we have images, we need to use a message format instead of simple string
  // The SDK query function accepts either a string or an async generator of messages
  if (imageContentBlocks.length > 0) {
    // Build content array with images and text
    const content = [...imageContentBlocks];
    if (finalCommand) {
      content.push({ type: 'text', text: finalCommand });
    }

    // Create an async generator that yields the message with images
    async function* messageGenerator() {
      yield {
        type: 'user',
        message: {
          role: 'user',
          content: content
        }
      };
    }

    return query({
      prompt: messageGenerator(),
      options: sdkOptions
    });
  }

  return query({
    prompt: finalCommand,
    options: sdkOptions
  });
}

/**
 * Creates or reuses a persistent query for browser MCP sessions
 *
 * @param {Object} params - Parameters
 * @param {string} params.finalCommand - The command/prompt to send
 * @param {Array} params.imageContentBlocks - Image content blocks (if any)
 * @param {Object} params.sdkOptions - SDK options
 * @param {string|null} params.sessionId - Session ID (null for new sessions)
 * @param {Object} params.options - Original query options
 * @param {Object} params.ws - WebSocket connection
 * @returns {Object} { queryInstance, input, persistentWrapper, tempSessionKey }
 */
export function createPersistentQuerySession({
  finalCommand,
  imageContentBlocks,
  sdkOptions,
  sessionId,
  options,
  ws
}) {
  // Use sessionId if available, otherwise use cwd as temporary key
  const sessionKey = sessionId
    ? `${options.cwd || 'global'}-${sessionId}`
    : `${options.cwd || 'global'}-new-${Date.now()}`;

  let tempSessionKey = null;
  if (!sessionId) {
    tempSessionKey = sessionKey;
    console.log(`🆕 Creating persistent Query for NEW browser MCP session: ${sessionKey}`);
  }

  let persistentWrapper = sessionId ? getPersistentQuery(sessionKey) : null;
  let queryInstance;
  let input = null;

  if (persistentWrapper && persistentWrapper.isActive) {
    // Reuse existing Query instance - push new message to input stream
    console.log(`♻️ Reusing persistent Query for browser MCP session: ${sessionKey}`);
    queryInstance = persistentWrapper.query;
    input = persistentWrapper.input;
    persistentWrapper.lastUsed = Date.now();
    resetQueryTimeout(sessionKey);

    // Update ws.sessionId so canUseTool can get the correct session ID
    if (ws.setSessionId && typeof ws.setSessionId === 'function') {
      ws.setSessionId(sessionId);
    }

    // Push the new message to the existing input stream (must be SDKUserMessage format)
    // Note: For subsequent messages, imageContentBlocks will be empty since images are only in first message
    const sdkMessage = textToSDKUserMessage(finalCommand, sessionId, imageContentBlocks);
    input.push(sdkMessage);
    console.log(`📤 Pushed new SDKUserMessage to persistent Query input stream`);
  } else {
    // Create new persistent Query with Pushable input
    console.log(`🆕 Creating new persistent Query for browser MCP session: ${sessionKey}`);
    input = new Pushable();

    // Push the first message in SDKUserMessage format
    // Note: For new sessions, sessionId might be null - it will be updated when we get the real session_id
    const sdkMessage = textToSDKUserMessage(finalCommand, sessionId || 'pending', imageContentBlocks);
    input.push(sdkMessage);

    queryInstance = query({
      prompt: input, // Use Pushable as input stream (AsyncIterable<SDKUserMessage>)
      options: sdkOptions
    });

    // Store as persistent Query
    persistentWrapper = createPersistentQuery(sessionKey, queryInstance, input, sdkOptions);
  }

  return {
    queryInstance,
    input,
    persistentWrapper,
    tempSessionKey
  };
}

/**
 * Sends completion event to WebSocket
 *
 * @param {Object} params - Parameters
 * @param {Object} params.ws - WebSocket connection
 * @param {string|null} params.capturedSessionId - Captured session ID
 * @param {string|null} params.sessionId - Original session ID
 * @param {string} params.command - Original command
 */
export function sendCompletionEvent({ ws, capturedSessionId, sessionId, command }) {
  console.log('Streaming complete, sending claude-complete event');
  ws.send({
    type: 'claude-complete',
    sessionId: capturedSessionId,
    exitCode: 0,
    isNewSession: !sessionId && !!command
  });
  console.log('claude-complete event sent');
}

/**
 * Sends error event to WebSocket
 *
 * @param {Object} params - Parameters
 * @param {Object} params.ws - WebSocket connection
 * @param {Error} params.error - Error object
 * @param {string|null} params.capturedSessionId - Captured session ID
 * @param {string|null} params.sessionId - Original session ID
 */
export function sendErrorEvent({ ws, error, capturedSessionId, sessionId }) {
  ws.send({
    type: 'claude-error',
    error: error.message,
    sessionId: capturedSessionId || sessionId || null
  });
}
