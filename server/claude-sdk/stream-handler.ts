/**
 * Stream handling for Claude SDK queries
 * Handles query creation and input stream management
 */

import { query } from '@anthropic-ai/claude-agent-sdk';

import { textToSDKUserMessage } from '@server/claude-sdk/message-handling';
import {
  getPersistentQuery,
  createPersistentQuery,
  resetQueryTimeout,
} from '@server/claude-sdk/persistent-queries';
import { Pushable } from '@server/claude-sdk/utilities';
import { createLogger } from '@server/utils/logger';

import type { Options, Query, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { ClaudeOptions, SDKOptions, MessageWriter } from '@server/claude-sdk/core';
import type { PersistentQueryWrapper } from '@server/claude-sdk/persistent-queries';
import type { WebSocket } from 'ws';

const log = createLogger(import.meta.url);

// Type definitions
export interface ImageContentBlock {
  type: 'image';
  source: {
    type: 'base64';
    media_type: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
    data: string;
  };
}

export interface CreatePersistentQuerySessionParams {
  finalCommand: string;
  imageContentBlocks: ImageContentBlock[];
  sdkOptions: SDKOptions;
  sessionId?: string | null;
  options: ClaudeOptions;
  ws: (WebSocket | MessageWriter) & { setSessionId?: (id: string) => void };
}

export interface PersistentQueryResult {
  queryInstance: Query;
  input: Pushable<SDKUserMessage>;
  persistentWrapper: PersistentQueryWrapper | null;
  tempSessionKey: string | null;
  /** true when an existing persistent query was reused (message already pushed) */
  reused: boolean;
}

export interface CompletionEventParams {
  ws: WebSocket | MessageWriter;
  capturedSessionId: string | undefined;
  sessionId: string | undefined;
  command: string;
}

export interface ErrorEventParams {
  ws: WebSocket | MessageWriter;
  error: Error;
  capturedSessionId: string | undefined;
  sessionId: string | undefined;
}

/**
 * Creates or reuses a persistent query session
 */
export function createPersistentQuerySession({
  finalCommand,
  imageContentBlocks,
  sdkOptions,
  sessionId,
  options,
  ws,
}: CreatePersistentQuerySessionParams): PersistentQueryResult {
  // Use sessionId if available, otherwise use cwd as temporary key
  const sessionKey = sessionId
    ? `${options.cwd || 'global'}-${sessionId}`
    : `${options.cwd || 'global'}-new-${Date.now()}`;

  let tempSessionKey: string | null = null;
  if (!sessionId) {
    tempSessionKey = sessionKey;
    log.debug(`Creating persistent Query for NEW session: ${sessionKey}`);
  }

  let persistentWrapper: PersistentQueryWrapper | null = sessionId
    ? getPersistentQuery(sessionKey)
    : null;
  let queryInstance: Query;
  let input: Pushable<SDKUserMessage>;
  let reused = false;

  if (persistentWrapper && persistentWrapper.isActive) {
    // Reuse existing Query instance - push new message to input stream
    log.debug(`Reusing persistent Query for session: ${sessionKey}`);
    queryInstance = persistentWrapper.query;
    input = persistentWrapper.input as Pushable<SDKUserMessage>;
    persistentWrapper.lastUsed = Date.now();
    resetQueryTimeout(sessionKey);
    reused = true;

    // Update ws.sessionId so canUseTool can get the correct session ID
    if (ws.setSessionId && typeof ws.setSessionId === 'function') {
      ws.setSessionId(sessionId!);
    }

    // Push the new message to the existing input stream (must be SDKUserMessage format)
    // Note: For subsequent messages, imageContentBlocks will be empty since images are only in first message
    const sdkMessage = textToSDKUserMessage(finalCommand, sessionId!, imageContentBlocks);
    input.push(sdkMessage);
    log.debug('Pushed new SDKUserMessage to persistent Query input stream');
  } else {
    // Create new persistent Query with Pushable input
    log.debug(`Creating new persistent Query for session: ${sessionKey}`);
    input = new Pushable<SDKUserMessage>();

    // Push the first message in SDKUserMessage format
    // Note: For new sessions, sessionId might be null - it will be updated when we get the real session_id
    const sdkMessage = textToSDKUserMessage(
      finalCommand,
      sessionId || 'pending',
      imageContentBlocks
    );
    input.push(sdkMessage);

    queryInstance = query({
      prompt: input, // Use Pushable as input stream (AsyncIterable<SDKUserMessage>)
      options: sdkOptions as Options,
    });

    // Store as persistent Query
    persistentWrapper = createPersistentQuery(sessionKey, queryInstance, input, sdkOptions);
  }

  return {
    queryInstance,
    input,
    persistentWrapper,
    tempSessionKey,
    reused,
  };
}

/**
 * Creates a one-shot query with string prompt for slash command parsing.
 * The SDK parses slash commands (e.g. /compact, /diff) only from string
 * prompts — when given AsyncIterable<SDKUserMessage>, the text is treated
 * as a regular user message and forwarded to the model.
 */
export function createSlashCommandQuery({
  finalCommand,
  sdkOptions,
}: {
  finalCommand: string;
  sdkOptions: SDKOptions;
}): Query {
  log.info(`Creating slash command query: ${finalCommand.trim().split(/\s/)[0]}`);
  return query({
    prompt: finalCommand,
    options: sdkOptions as Options,
  });
}

/**
 * Sends completion event to WebSocket
 */
export function sendCompletionEvent({
  ws,
  capturedSessionId,
  sessionId,
  command,
}: CompletionEventParams): void {
  log.debug('Streaming complete, sending claude-complete event');
  const maybeSender = ws as { send?: (data: unknown) => void };
  maybeSender.send?.({
    type: 'claude-complete',
    sessionId: capturedSessionId,
    exitCode: 0,
    isNewSession: !sessionId && !!command,
  });
  log.debug('claude-complete event sent');
}

/**
 * Sends error event to WebSocket
 */
export function sendErrorEvent({
  ws,
  error,
  capturedSessionId,
  sessionId,
}: ErrorEventParams): void {
  const maybeSender = ws as { send?: (data: unknown) => void };
  maybeSender.send?.({
    type: 'claude-error',
    error: error.message,
    sessionId: capturedSessionId || sessionId || null,
  });
}
