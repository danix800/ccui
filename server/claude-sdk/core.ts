/**
 * Core SDK query functionality - the main queryClaudeSDK function and mapCliOptionsToSDK
 * This module orchestrates the other modules for Claude SDK integration
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import { handleImages, cleanupTempFiles } from '@server/claude-sdk/image-handling';
import { loadMcpConfig, hasBrowserMCP } from '@server/claude-sdk/mcp-config';
import {
  runPersistentMessageLoop,
  handleQueryCompletion,
  handleQueryError,
} from '@server/claude-sdk/message-loop';
import {
  closePersistentQuery,
  findPersistentQueryBySessionId,
} from '@server/claude-sdk/persistent-queries';
import {
  addSession,
  getSession,
  markSessionAborted,
  removeSession,
  updateSessionStatus,
  type QueryInstance,
} from '@server/claude-sdk/session-management';
import {
  createPersistentQuerySession,
  sendCompletionEvent,
  sendErrorEvent,
} from '@server/claude-sdk/stream-handler';
import {
  isAIMasterSession,
  getAIMasterOrchestrationTools,
  createCanUseToolCallback,
} from '@server/claude-sdk/tool-executor';
import appSessionRepository from '@server/repositories/app-session';
import { CLAUDE_MODELS } from '@shared/modelConstants';

import type { ImageData } from '@server/claude-sdk/image-handling';
import type { PersistentQueryWrapper } from '@server/claude-sdk/index';
import type { SDKUserMessage } from '@server/claude-sdk/message-handling';
import type { MessageLoopResult } from '@server/claude-sdk/message-loop';
import type { Pushable } from '@server/claude-sdk/utilities';
import type { PermissionPolicy } from '@server/domain/session/permission-policy';
import type { WebSocket } from 'ws';

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unknown error';
}

// Type definitions
export interface ToolSettings {
  allowedTools?: string[];
  disallowedTools?: string[];
  skipPermissions?: boolean;
}

export type { PermissionPolicy } from '@server/domain/session/permission-policy';

export interface ClaudeOptions {
  sessionId?: string;
  appSessionId?: string;
  cwd?: string;
  toolsSettings?: ToolSettings;
  permissionMode?: string;
  permissionPolicy?: PermissionPolicy | null;
  images?: unknown[];
  model?: string;
  resumeSessionAt?: string;
}

export interface SDKOptions {
  cwd?: string;
  permissionMode?: string;
  allowedTools?: string[];
  disallowedTools?: string[];
  model?: string;
  systemPrompt?: {
    type: string;
    preset: string;
    append?: string;
  };
  settingSources?: string[];
  resume?: string;
  resumeSessionAt?: string;
  mcpServers?: unknown;
  // canUseTool has a complex signature that doesn't match SDK's simpler type
  // We cast when passing to SDK
  canUseTool?: unknown;
  skipWebFetchPreflight?: boolean;
}

/**
 * Minimal writer interface for sending messages
 * This allows both WebSocket and custom writer objects to be used
 */
export interface MessageWriter {
  send: (data: unknown) => void;
  setSessionId?: (id: string) => void;
  getSessionId?: () => string | null;
}

/**
 * Reads user's ~/.claude/settings.json and extracts SDK Options-level fields
 * that are not part of the Settings interface (so not loaded via settingSources).
 * Results are cached after first read.
 */
let _cachedUserOptionsFromSettings: { skipWebFetchPreflight?: boolean } | null = null;
function getUserOptionsFromSettings(): { skipWebFetchPreflight?: boolean } {
  if (_cachedUserOptionsFromSettings !== null) return _cachedUserOptionsFromSettings;
  _cachedUserOptionsFromSettings = {};
  try {
    const settingsPath = path.join(os.homedir(), '.claude', 'settings.json');
    const content = fs.readFileSync(settingsPath, 'utf8');
    const settings = JSON.parse(content);
    if (typeof settings.skipWebFetchPreflight === 'boolean') {
      _cachedUserOptionsFromSettings.skipWebFetchPreflight = settings.skipWebFetchPreflight;
    }
  } catch {
    // File doesn't exist or is not valid JSON - use defaults
  }
  return _cachedUserOptionsFromSettings;
}

/**
 * Maps CLI options to SDK-compatible options format
 */
function mapCliOptionsToSDK(options: ClaudeOptions = {}): SDKOptions {
  const {
    sessionId,
    cwd,
    toolsSettings,
    permissionMode,
    permissionPolicy,
    images: _images,
  } = options;

  // Debug log to verify permissionPolicy is received
  console.log('[mapCliOptionsToSDK] Received permissionPolicy:', JSON.stringify(permissionPolicy));

  const sdkOptions: SDKOptions = {};

  // Map working directory
  if (cwd) {
    sdkOptions.cwd = cwd;
  }

  // Map permission mode
  if (permissionMode && permissionMode !== 'default') {
    sdkOptions.permissionMode = permissionMode;
  }

  // Map tool settings
  const settings: ToolSettings = toolsSettings || {
    allowedTools: [],
    disallowedTools: [],
    skipPermissions: false,
  };

  // Handle tool permissions
  if (settings.skipPermissions && permissionMode !== 'plan') {
    // When skipping permissions, use bypassPermissions mode
    sdkOptions.permissionMode = 'bypassPermissions';
  }

  // Handle permissionPolicy.mode === 'bypass_all' from MCP create_session
  // This allows child sessions to bypass all permission checks when requested
  if (permissionPolicy?.mode === 'bypass_all') {
    sdkOptions.permissionMode = 'bypassPermissions';
    console.log(
      '[PermissionPolicy] bypass_all mode enabled - all permissions will be auto-approved'
    );
  }

  // Map allowed tools (always set to avoid implicit "allow all" defaults).
  // This does not grant permissions by itself; it just configures the SDK,
  // introduced because leaving it undefined made the SDK treat it as "all tools allowed."
  const allowedTools = [...(settings.allowedTools || [])];

  // Add plan mode default tools
  if (permissionMode === 'plan') {
    const planModeTools = [
      'Read',
      'Task',
      'exit_plan_mode',
      'TodoRead',
      'TodoWrite',
      'WebFetch',
      'WebSearch',
    ];
    for (const tool of planModeTools) {
      if (!allowedTools.includes(tool)) {
        allowedTools.push(tool);
      }
    }
  }

  sdkOptions.allowedTools = allowedTools;

  // Map disallowed tools (always set so the SDK doesn't treat "undefined" as permissive).
  // This does not override allowlists; it only feeds the canUseTool gate.
  sdkOptions.disallowedTools = settings.disallowedTools || [];

  // Map model - check environment variable first, then options, then default
  // Valid models: sonnet, opus, haiku, opusplan, sonnet[1m]
  const defaultModel = process.env.CLAUDE_DEFAULT_MODEL || CLAUDE_MODELS.DEFAULT;
  sdkOptions.model = options.model || defaultModel;
  console.log(`Using model: ${sdkOptions.model}`);

  // Map system prompt configuration
  // When appSessionId is available, inject session context so the session
  // knows its own IDs and can pass them to child sessions via create_session.
  const sessionContextParts: string[] = [];
  if (options.appSessionId) {
    sessionContextParts.push(`<app-session-id>${options.appSessionId}</app-session-id>`);
  }
  if (options.cwd) {
    sessionContextParts.push(`<project-path>${options.cwd}</project-path>`);
  }

  sdkOptions.systemPrompt = {
    type: 'preset',
    preset: 'claude_code', // Required to use CLAUDE.md
    ...(sessionContextParts.length > 0 && {
      append: `<session-context>\n${sessionContextParts.join('\n')}\n</session-context>`,
    }),
  };

  // Map setting sources for CLAUDE.md loading
  // This loads CLAUDE.md from project, user (~/.config/claude/CLAUDE.md), and local directories
  sdkOptions.settingSources = ['project', 'user', 'local'];

  // Map resume session
  if (sessionId) {
    sdkOptions.resume = sessionId;
  }

  // Map resumeSessionAt for conversation rewind
  if (options.resumeSessionAt) {
    sdkOptions.resumeSessionAt = options.resumeSessionAt;
  }

  // Apply Options-level fields from user's settings.json that the SDK
  // doesn't load via settingSources (they're on Options, not Settings)
  const userOptions = getUserOptionsFromSettings();
  if (userOptions.skipWebFetchPreflight !== undefined) {
    sdkOptions.skipWebFetchPreflight = userOptions.skipWebFetchPreflight;
  }

  return sdkOptions;
}

/**
 * Executes a Claude query using the SDK
 */
async function queryClaudeSDK(
  command: string,
  options: ClaudeOptions = {},
  ws: WebSocket | MessageWriter
): Promise<void> {
  const { sessionId } = options;
  let capturedSessionId: string | null | undefined = sessionId;
  let sessionCreatedSent = false;
  let tempImagePaths: string[] = [];
  let tempDir: string | null = null;
  let browserMCP = false;
  let persistentWrapper: PersistentQueryWrapper | null = null;

  try {
    // Map CLI options to SDK format
    const sdkOptions = mapCliOptionsToSDK(options);

    // AI Master session detection and auto-allow orchestration tools
    // This allows AI Master to use MCP tools without UI approval, solving the
    // circular dependency where AI Master needs to approve child session permissions
    // but its own MCP tool calls would also need approval.
    if (isAIMasterSession(options.cwd)) {
      sdkOptions.allowedTools = [
        ...(sdkOptions.allowedTools || []),
        ...getAIMasterOrchestrationTools(),
      ];
      console.log('[AI Master] Auto-allowing orchestration tools for AI Master session');
    }

    // Load MCP configuration
    const mcpServers = await loadMcpConfig(options.cwd);
    if (mcpServers) {
      sdkOptions.mcpServers = mcpServers;
    }

    // Handle images - save to persistent files and create base64 content blocks
    const imageResult = await handleImages(
      command,
      options.images as ImageData[] | undefined,
      options.cwd,
      options.sessionId
    );
    const finalCommand = imageResult.modifiedCommand;
    const imageContentBlocks = imageResult.imageContentBlocks || [];
    // Note: We no longer store these for cleanup since images are now persistent
    // Keep variables for backwards compatibility with session tracking
    tempImagePaths = imageResult.imagePaths;
    tempDir = imageResult.imageDir;

    // Create the canUseTool callback using the tool-executor module
    sdkOptions.canUseTool = createCanUseToolCallback({
      sdkOptions,
      options,
      ws: ws as (WebSocket | MessageWriter) & {
        getSessionId?: () => string | null;
        send?: (data: unknown) => void;
        setSessionId?: (id: string) => void;
      },
      getSessionId: () => capturedSessionId || sessionId || null,
    });

    // Check if browser MCP is present (still needed for timeout management)
    browserMCP = hasBrowserMCP(mcpServers);
    let queryInstance: unknown;
    let sessionInput: unknown = null;
    let tempSessionKey: string | null = null;

    // All sessions use Pushable-based persistent Query so that send_message
    // can inject messages via input.push() without creating a new Query instance.
    {
      const result = createPersistentQuerySession({
        finalCommand,
        imageContentBlocks,
        sdkOptions,
        sessionId,
        options,
        ws,
      });
      queryInstance = result.queryInstance;
      sessionInput = result.input;
      persistentWrapper = result.persistentWrapper;
      tempSessionKey = result.tempSessionKey;

      // If the persistent query was reused, the message has already been pushed
      // to the existing input stream.  The original message loop (from the first
      // queryClaudeSDK call) is still running on this iterator and will pick up
      // the pushed message.  Starting a second loop here would create two
      // competing consumers on the same async iterator — only one would receive
      // each SDK message, causing lost/stuck responses.
      if (result.reused) {
        console.log('📎 Persistent query reused — skipping duplicate message loop');
        // Mark session as running again so the sidebar shows blue
        const activeKey = capturedSessionId || options.appSessionId;
        if (activeKey) {
          updateSessionStatus(activeKey, 'running');
          // Broadcast session.status(isProcessing: true) so the frontend clears
          // its abortedSessionIds set and renders events from the new turn.
          const maybeSender = ws as { send?: (data: unknown) => void };
          maybeSender.send?.({
            type: 'session.status',
            provider: 'claude',
            sessionId: activeKey,
            isProcessing: true,
            timestamp: Date.now(),
          });
        }
        return;
      }
    }

    // Track the query instance for abort capability
    // Register immediately with whichever ID is available so abort can always find it.
    // For new sessions: appSessionId is available but provider sessionId is not yet known.
    // For resumed sessions: both are available.
    const earlySessionId = capturedSessionId || options.appSessionId;
    if (earlySessionId) {
      addSession(
        earlySessionId,
        queryInstance as QueryInstance,
        tempImagePaths,
        tempDir,
        options.cwd,
        finalCommand || command,
        options.permissionPolicy,
        sessionInput as Pushable<SDKUserMessage> | undefined
      );
    }

    // Process streaming messages
    console.log('Starting persistent message loop for session:', capturedSessionId || 'NEW');

    // Run the persistent message loop (all sessions use persistent queries)
    const loopResult: MessageLoopResult = await runPersistentMessageLoop({
      queryInstance,
      ws: ws as (WebSocket | MessageWriter) & {
        send?: (data: unknown) => void;
        setSessionId?: (id: string) => void;
      },
      options,
      finalCommand: finalCommand || command,
      sessionId,
      capturedSessionId,
      sessionCreatedSent,
      tempImagePaths,
      tempDir,
      persistentWrapper: persistentWrapper!,
      tempSessionKey,
    });

    capturedSessionId = loopResult.capturedSessionId;
    sessionCreatedSent = loopResult.sessionCreatedSent;

    // Handle completion
    handleQueryCompletion({
      isPersistent: !!persistentWrapper,
      persistentWrapper,
      capturedSessionId,
      sessionId,
      options,
    });

    // Clean up temporary image files
    await cleanupTempFiles(tempImagePaths, tempDir);

    // Send completion event
    sendCompletionEvent({
      ws,
      capturedSessionId: capturedSessionId || undefined,
      sessionId,
      command,
    });
  } catch (error: unknown) {
    const errorObj = error instanceof Error ? error : new Error(getErrorMessage(error));
    console.error('SDK query error:', getErrorMessage(error));

    // Handle error completion
    handleQueryError({
      isPersistent: !!(persistentWrapper && browserMCP),
      capturedSessionId,
      sessionId,
      options,
    });

    // Clean up temporary image files on error
    await cleanupTempFiles(tempImagePaths, tempDir);

    // Improve error message for common SDK errors
    let errorMessage = getErrorMessage(error);
    if (errorMessage && errorMessage.includes('Stream closed')) {
      errorMessage = 'Tool permission request failed: The request timed out. Please try again.';
    }

    // Send error to WebSocket
    sendErrorEvent({
      ws,
      error: errorObj,
      capturedSessionId: capturedSessionId || undefined,
      sessionId,
    });

    throw errorObj;
  }
}

/**
 * Attempts to abort a session by searching the persistentQueries map.
 * This is a fallback for when the session has been removed from activeSessions
 * but its CLI process is still alive (orphaned session).
 */
async function abortViaPersistentQuery(sessionId: string): Promise<boolean> {
  const found = findPersistentQueryBySessionId(sessionId);
  if (!found) return false;

  const { key, wrapper } = found;
  console.log(`[abortViaPersistentQuery] Found persistent query for session ${sessionId}: ${key}`);

  // Close the query (kills CLI process)
  try {
    const queryWithClose = wrapper.query as { close?: () => void };
    if (typeof queryWithClose.close === 'function') {
      queryWithClose.close();
    }
  } catch {
    // Process may have already exited
  }

  // As a fallback, ensure the child process is killed if still alive
  const transport = (wrapper.query as unknown as { transport?: QueryInstance['transport'] })
    ?.transport;
  if (transport?.child && !transport.child.killed && transport.child.exitCode === null) {
    transport.child.kill?.('SIGTERM');
  }

  // Clean up persistent query
  await closePersistentQuery(key);

  return true;
}

/**
 * Aborts an active SDK session
 */
async function abortClaudeSDKSession(sessionId: string): Promise<boolean> {
  const session = getSession(sessionId);

  if (!session) {
    // Fallback: try to find and kill via persistentQueries map.
    // This handles orphaned sessions that were removed from activeSessions
    // (e.g., by acknowledgeSessionCompletion) but whose CLI process is still alive.
    console.log(
      `[abortClaudeSDKSession] Session ${sessionId} not found in activeSessions, searching persistentQueries...`
    );
    const killed = await abortViaPersistentQuery(sessionId);
    if (killed) {
      console.log(
        `[abortClaudeSDKSession] Session ${sessionId} killed via persistent query fallback`
      );
      try {
        await appSessionRepository.update(sessionId, { status: 'aborted' });
      } catch {
        // sessionId might be provider session ID, not app session ID - non-fatal
      }
      return true;
    }
    console.log(`[abortClaudeSDKSession] Session ${sessionId} not found in any tracking map`);
    return false;
  }

  // Check if the session is already completed or failed - no need to abort
  if (session.status === 'completed' || session.status === 'failed') {
    console.log(`Session ${sessionId} already ${session.status}, skipping abort`);
    return true;
  }

  try {
    console.log(`Aborting SDK session: ${sessionId}`);

    // Mark session as aborted BEFORE close to prevent the message loop
    // from sending any further messages to the frontend
    markSessionAborted(sessionId);

    // Use query.close() to forcefully terminate the underlying process.
    // Unlike interrupt() which only sends a control message, close()
    // terminates the CLI subprocess and cleans up all resources.
    const query = session.instance;
    try {
      query.close();
      console.log(`Session ${sessionId} closed successfully`);
    } catch (closeError: unknown) {
      const closeMessage = getErrorMessage(closeError);
      // Process may have already exited
      if (
        closeMessage.includes('ProcessTransport is not ready') ||
        closeMessage.includes('Cannot write to terminated process') ||
        closeMessage.includes('already') ||
        closeMessage.includes('closed')
      ) {
        console.log(`Session ${sessionId} already closed or process exited, continuing cleanup`);
      } else {
        console.warn(`Session ${sessionId} close error (non-fatal): ${closeMessage}`);
      }
    }

    // As a fallback, ensure the child process is killed if still alive
    const transport = query?.transport;
    if (transport?.child && !transport.child.killed && transport.child.exitCode === null) {
      console.log(`Session ${sessionId} child process still alive after close, sending SIGTERM`);
      transport.child.kill?.('SIGTERM');
    }

    // Clean up temporary image files
    await cleanupTempFiles(session.tempImagePaths, session.tempDir);

    // Clean up persistent query to prevent stale reuse after abort
    if (session.projectPath) {
      const sessionKey = `${session.projectPath}-${sessionId}`;
      await closePersistentQuery(sessionKey);
    }

    // Remove from in-memory active sessions so it no longer appears as "active"
    // in sessions.active broadcasts and sidebar after refresh
    removeSession(sessionId);

    // Persist the aborted status to the database so it survives page refresh
    try {
      await appSessionRepository.update(sessionId, { status: 'aborted' });
    } catch {
      // sessionId might be provider session ID, not app session ID - non-fatal
    }

    return true;
  } catch (error: unknown) {
    console.error(`Error aborting session ${sessionId}:`, getErrorMessage(error));
    // Even on error, try to clean up the session state
    try {
      await cleanupTempFiles(session.tempImagePaths, session.tempDir);
      if (session.projectPath) {
        const sessionKey = `${session.projectPath}-${sessionId}`;
        await closePersistentQuery(sessionKey);
      }
      removeSession(sessionId);
      try {
        await appSessionRepository.update(sessionId, { status: 'aborted' });
      } catch {
        // non-fatal
      }
    } catch (cleanupError: unknown) {
      console.error(`Error during cleanup of session ${sessionId}:`, getErrorMessage(cleanupError));
    }
    return false;
  }
}

export { mapCliOptionsToSDK, queryClaudeSDK, abortClaudeSDKSession };
