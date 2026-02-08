/**
 * Message processing loops for Claude SDK
 * Handles both persistent and regular query iteration
 */

import { WebSocket } from 'ws';
import { transformMessage, extractTokenBudget } from './message-handling.js';
import {
  addSession,
  updateSessionStatus,
  scheduleSessionRemoval
} from './session-management.js';
import { resetQueryTimeout } from './persistent-queries.js';
import { ClaudeOptions } from './core.js';

// Type definitions
export interface MessageLoopParams {
  queryInstance: any;
  ws: WebSocket & {
    send?: (data: any) => void;
    setSessionId?: (id: string) => void;
  };
  options: ClaudeOptions;
  finalCommand: string;
  sessionId?: string | null;
  capturedSessionId?: string | null;
  sessionCreatedSent: boolean;
  tempImagePaths: string[];
  tempDir: string | null;
}

export interface PersistentMessageLoopParams extends MessageLoopParams {
  persistentWrapper: any;
  tempSessionKey?: string | null;
}

export interface SessionCaptureParams {
  message: any;
  ws: WebSocket & {
    send?: (data: any) => void;
    setSessionId?: (id: string) => void;
  };
  queryInstance: any;
  options: ClaudeOptions;
  finalCommand: string;
  sessionId?: string | null;
  capturedSessionId?: string | null;
  sessionCreatedSent: boolean;
  tempImagePaths: string[];
  tempDir: string | null;
}

export interface ProcessMessageParams {
  message: any;
  ws: WebSocket & { send?: (data: any) => void };
  queryInstance: any;
  options: ClaudeOptions;
  finalCommand: string;
  sessionId?: string | null;
  capturedSessionId?: string | null;
  sessionCreatedSent: boolean;
  tempImagePaths: string[];
  tempDir: string | null;
  isPersistent: boolean;
}

export interface SessionState {
  capturedSessionId?: string | null;
  sessionCreatedSent: boolean;
}

export interface ProcessMessageResult extends SessionState {
  shouldBreak: boolean;
}

export interface MessageLoopResult extends SessionState {
  loopCompleted: boolean;
}

export interface QueryCompletionParams {
  isPersistent: boolean;
  persistentWrapper?: any;
  capturedSessionId?: string | null;
  sessionId?: string | null;
  options: ClaudeOptions;
}

export interface QueryErrorParams {
  isPersistent: boolean;
  capturedSessionId?: string | null;
  sessionId?: string | null;
  options: ClaudeOptions;
}

/**
 * Sends a transformed message to the WebSocket client
 */
function sendTransformedMessage(ws: WebSocket & { send?: (data: any) => void }, message: any, sessionId: string | null): void {
  const transformedMessage = transformMessage(message);
  (ws as any).send({
    type: 'claude-response',
    data: transformedMessage,
    sessionId: sessionId || null
  });
}

/**
 * Handles token budget extraction and sending
 */
function handleTokenBudget(ws: WebSocket & { send?: (data: any) => void }, message: any, sessionId: string | null): void {
  const tokenBudget = extractTokenBudget(message);
  if (tokenBudget) {
    console.log('Token budget from modelUsage:', tokenBudget);
    (ws as any).send({
      type: 'token-budget',
      data: tokenBudget,
      sessionId: sessionId || null
    });
  }
}

/**
 * Handles session ID capture from first message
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
}: SessionCaptureParams): SessionState {
  if (!message.session_id || capturedSessionId) {
    return { capturedSessionId, sessionCreatedSent };
  }

  const newCapturedSessionId = message.session_id;
  addSession(
    newCapturedSessionId,
    queryInstance,
    tempImagePaths,
    tempDir,
    options.cwd || null,
    finalCommand,
    options.permissionPolicy || null
  );

  if (ws.setSessionId && typeof ws.setSessionId === 'function') {
    ws.setSessionId(newCapturedSessionId);
  }

  let newSessionCreatedSent = sessionCreatedSent;
  if (!sessionId && !sessionCreatedSent) {
    newSessionCreatedSent = true;
    (ws as any).send({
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
}: ProcessMessageParams): ProcessMessageResult {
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
  sendTransformedMessage(ws, message, currentSessionId || null);

  // Handle result messages
  let shouldBreak = false;
  if (message.type === 'result') {
    handleTokenBudget(ws, message, currentSessionId || null);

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
}: PersistentMessageLoopParams): Promise<MessageLoopResult> {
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
}: MessageLoopParams): Promise<MessageLoopResult> {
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
 */
export function handleQueryCompletion({
  isPersistent,
  persistentWrapper,
  capturedSessionId,
  sessionId,
  options
}: QueryCompletionParams): void {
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
 */
export function handleQueryError({
  isPersistent,
  capturedSessionId,
  sessionId,
  options
}: QueryErrorParams): void {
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