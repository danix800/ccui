/**
 * WebSocket Chat Handler
 *
 * Handles chat WebSocket connections for Claude, Cursor, and Codex interactions.
 * Processes commands, manages sessions, and handles permission requests.
 */

import {
  queryClaudeSDK,
  abortClaudeSDKSession,
  isClaudeSDKSessionActive,
  getActiveClaudeSDKSessions,
  resolveToolApproval,
} from '../claude-sdk.js';
import {
  spawnCursor,
  abortCursorSession,
  isCursorSessionActive,
  getActiveCursorSessions,
} from '../cursor-cli.js';
import {
  queryCodex,
  abortCodexSession,
  isCodexSessionActive,
  getActiveCodexSessions,
} from '../openai-codex.js';
import appSessionService from '../services/app-session-service.js';

import { getConnectedClients } from './shared-state.js';
import { WebSocketWriter } from './ws-connection-manager.js';

import type { MessageWriter as ClaudeMessageWriter } from '../claude-sdk/core.js';
import type { WebSocket } from 'ws';

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown error';
  }
}

interface MessageData {
  type: string;
  command?: string;
  options?: unknown;
  sessionId?: string;
  provider?: string;
  requestId?: string;
  allow?: boolean;
  updatedInput?: unknown;
  message?: string;
  rememberEntry?: unknown;
  appSessionId?: string;
}

interface ClaudeCommandData {
  type: 'claude-command';
  command?: string;
  options?: Record<string, unknown> & {
    projectPath?: string;
    sessionId?: string;
    appSessionId?: string;
    clientMessageId?: string;
  };
}

interface CursorCommandData {
  type: 'cursor-command';
  command?: string;
  options?: Record<string, unknown> & {
    cwd?: string;
    sessionId?: string;
    model?: string;
    appSessionId?: string;
    clientMessageId?: string;
  };
}

interface CodexCommandData {
  type: 'codex-command';
  command?: string;
  options?: Record<string, unknown> & {
    projectPath?: string;
    cwd?: string;
    sessionId?: string;
    model?: string;
    appSessionId?: string;
    clientMessageId?: string;
  };
}

interface CursorResumeData {
  type: 'cursor-resume';
  sessionId: string;
  options?: {
    cwd?: string;
  };
}

interface AbortSessionData {
  type: 'abort-session';
  sessionId: string;
  provider?: string;
}

interface PermissionResponseData {
  type: 'claude-permission-response';
  requestId?: string;
  allow?: boolean;
  updatedInput?: unknown;
  message?: string;
  rememberEntry?: unknown;
}

interface CursorAbortData {
  type: 'cursor-abort';
  sessionId: string;
}

interface CheckSessionStatusData {
  type: 'check-session-status';
  sessionId: string;
  provider?: string;
}

// interface GetActiveSessionsData {
//   type: 'get-active-sessions';
// }

/**
 * Handle chat WebSocket connections
 * @param ws - The WebSocket connection
 */
export function handleChatConnection(ws: WebSocket): void {
  console.log('[INFO] Chat WebSocket connected');

  const connectedClients = getConnectedClients();
  // Add to connected clients for project updates
  connectedClients.add(ws);

  // Wrap WebSocket with writer for consistent interface with SSEStreamWriter
  const writer = new WebSocketWriter(ws);

  ws.on('message', async (message: Buffer | string) => {
    try {
      const raw = message.toString();
      // Optional WS debug logging (server-side). Enable with:
      //   CCUI_WS_DEBUG=1
      //   CCUI_WS_DEBUG_INCLUDE_CONTENT=1  (optional, includes raw payload content)
      if (process.env.CCUI_WS_DEBUG === '1') {
        const includeContent = process.env.CCUI_WS_DEBUG_INCLUDE_CONTENT === '1';
        const meta = includeContent
          ? { raw }
          : {
              size: raw.length,
              type: (() => {
                try {
                  const parsed = JSON.parse(raw) as { type?: unknown };
                  return typeof parsed?.type === 'string' ? parsed.type : undefined;
                } catch {
                  return undefined;
                }
              })(),
            };
        console.log(
          '[WSDBG]',
          JSON.stringify({ ts: new Date().toISOString(), direction: 'in', ...meta })
        );
      }

      const parsed = JSON.parse(raw) as unknown;
      if (!isRecord(parsed) || typeof parsed.type !== 'string') {
        return;
      }
      const data = parsed as unknown as MessageData;

      if (data.type === 'claude-command') {
        await handleClaudeCommand(data as unknown as ClaudeCommandData, writer);
      } else if (data.type === 'cursor-command') {
        await handleCursorCommand(data as unknown as CursorCommandData, writer);
      } else if (data.type === 'codex-command') {
        await handleCodexCommand(data as unknown as CodexCommandData, writer);
      } else if (data.type === 'cursor-resume') {
        await handleCursorResume(data as unknown as CursorResumeData, writer);
      } else if (data.type === 'abort-session') {
        await handleAbortSession(data as unknown as AbortSessionData, writer);
      } else if (data.type === 'claude-permission-response') {
        handlePermissionResponse(data as unknown as PermissionResponseData);
      } else if (data.type === 'cursor-abort') {
        handleCursorAbort(data as unknown as CursorAbortData, writer);
      } else if (data.type === 'check-session-status') {
        handleCheckSessionStatus(data as unknown as CheckSessionStatusData, writer);
      } else if (data.type === 'get-active-sessions') {
        handleGetActiveSessions(writer);
      }
    } catch (error: unknown) {
      console.error('[ERROR] Chat WebSocket error:', getErrorMessage(error));
      writer.send({
        type: 'error',
        error: getErrorMessage(error),
      });
    }
  });

  ws.on('close', () => {
    console.log('Chat client disconnected');
    // Remove from connected clients
    connectedClients.delete(ws);
  });
}

/**
 * Handle Claude command messages
 * @param data - The message data
 * @param writer - The WebSocket writer
 * @param connectedClients - Connected clients set
 */
async function handleClaudeCommand(
  data: ClaudeCommandData,
  writer: WebSocketWriter
): Promise<void> {
  console.log('[DEBUG] User message:', data.command || '[Continue/Resume]');
  console.log('Project:', data.options?.projectPath || 'Unknown');
  console.log('Session:', data.options?.sessionId ? 'Resume' : 'New');

  const options = (data.options ??= {});
  const appSessionId = options.appSessionId;
  const projectPath = options.projectPath;
  const provider = 'claude';

  if (appSessionId && projectPath) {
    await appSessionService.ensureAppSession({
      appSessionId,
      projectPath,
      provider,
    });
  }

  if (appSessionId && projectPath && data.command) {
    appSessionService.recordUserMessage({
      appSessionId,
      projectPath,
      role: 'user',
      content: data.command,
      messageId: options.clientMessageId,
    });
  }

  if (appSessionId && !options.sessionId) {
    const providerSessionId = appSessionService.getProviderSessionIdByAppSession(appSessionId);
    if (providerSessionId) {
      options.sessionId = providerSessionId;
    }
  }

  // Broadcast user message to all connected clients for multi-panel sync.
  if (data.command && (data.options?.sessionId || appSessionId)) {
    writer.send({
      type: 'chat.message',
      role: 'user',
      sessionId: appSessionId || data.options?.sessionId,
      content: data.command,
      timestamp: Date.now(),
      clientMessageId: options.clientMessageId,
    });
  }

  // Use Claude Agents SDK
  const wrappedWriter = wrapWriterWithAppSession(writer, appSessionId, provider);
  await queryClaudeSDK(
    data.command || '',
    options,
    wrappedWriter as unknown as ClaudeMessageWriter
  );
}

/**
 * Handle Cursor command messages
 * @param data - The message data
 * @param writer - The WebSocket writer
 */
async function handleCursorCommand(
  data: CursorCommandData,
  writer: WebSocketWriter
): Promise<void> {
  console.log('[DEBUG] Cursor message:', data.command || '[Continue/Resume]');
  console.log('Project:', data.options?.cwd || 'Unknown');
  console.log('Session:', data.options?.sessionId ? 'Resume' : 'New');
  console.log('Model:', data.options?.model || 'default');
  const options = (data.options ??= {});
  const appSessionId = options.appSessionId;
  const projectPath = options.cwd;
  const provider = 'cursor';

  if (appSessionId && projectPath) {
    await appSessionService.ensureAppSession({
      appSessionId,
      projectPath,
      provider,
    });
  }

  if (appSessionId && projectPath && data.command) {
    appSessionService.recordUserMessage({
      appSessionId,
      projectPath,
      role: 'user',
      content: data.command,
      messageId: options.clientMessageId,
    });
  }

  if (appSessionId && !options.sessionId) {
    const providerSessionId = appSessionService.getProviderSessionIdByAppSession(appSessionId);
    if (providerSessionId) {
      options.sessionId = providerSessionId;
    }
  }

  const wrappedWriter = wrapWriterWithAppSession(writer, appSessionId, provider);
  await spawnCursor(
    data.command || '',
    options,
    wrappedWriter as unknown as {
      send: (data: unknown) => void;
      setSessionId?: (sessionId: string) => void;
    }
  );
}

/**
 * Handle Codex command messages
 * @param data - The message data
 * @param writer - The WebSocket writer
 */
async function handleCodexCommand(data: CodexCommandData, writer: WebSocketWriter): Promise<void> {
  console.log('[DEBUG] Codex message:', data.command || '[Continue/Resume]');
  console.log('Project:', data.options?.projectPath || data.options?.cwd || 'Unknown');
  console.log('Session:', data.options?.sessionId ? 'Resume' : 'New');
  console.log('Model:', data.options?.model || 'default');
  const options = (data.options ??= {});
  const appSessionId = options.appSessionId;
  const projectPath = options.projectPath || options.cwd;
  const provider = 'codex';

  if (appSessionId && projectPath) {
    await appSessionService.ensureAppSession({
      appSessionId,
      projectPath,
      provider,
    });
  }

  if (appSessionId && projectPath && data.command) {
    appSessionService.recordUserMessage({
      appSessionId,
      projectPath,
      role: 'user',
      content: data.command,
      messageId: options.clientMessageId,
    });
  }

  if (appSessionId && !options.sessionId) {
    const providerSessionId = appSessionService.getProviderSessionIdByAppSession(appSessionId);
    if (providerSessionId) {
      options.sessionId = providerSessionId;
    }
  }

  const wrappedWriter = wrapWriterWithAppSession(writer, appSessionId, provider);
  await queryCodex(
    data.command || '',
    options,
    wrappedWriter as unknown as { send: (data: unknown) => void }
  );
}

function rewritePayloadSessionId(
  data: unknown,
  appSessionId: string,
  providerSessionId: string
): unknown {
  if (!isRecord(data) || !isRecord(data.data)) {
    return data;
  }

  const next: UnknownRecord = { ...data };
  const payload: UnknownRecord = { ...data.data };

  if (payload.session_id === providerSessionId) {
    payload.session_id = appSessionId;
  }

  if (isRecord(payload.message)) {
    const message: UnknownRecord = { ...payload.message };
    if (message.session_id === providerSessionId) {
      message.session_id = appSessionId;
    }
    payload.message = message;
  }

  next.data = payload;
  return next;
}

function wrapWriterWithAppSession(
  writer: WebSocketWriter,
  appSessionId?: string,
  provider?: string
): WebSocketWriter {
  if (!appSessionId) return writer;

  const wrapped: WebSocketWriter = {
    send: (data: unknown) => {
      if (!isRecord(data)) {
        writer.send(data);
        return;
      }

      const type = typeof data.type === 'string' ? data.type : undefined;
      const providerSessionId = typeof data.sessionId === 'string' ? data.sessionId : null;

      if ((type === 'session-created' || type === 'session.created') && providerSessionId) {
        void appSessionService.bindProviderSession({
          appSessionId,
          providerSessionId,
          provider,
        });

        writer.send({
          type: 'session.created',
          sessionId: appSessionId,
          provider: provider || undefined,
          model: typeof data.model === 'string' ? data.model : undefined,
          cwd: typeof data.cwd === 'string' ? data.cwd : undefined,
          providerSessionId,
          timestamp: Date.now(),
        });
        return;
      }

      let resolvedAppSessionId = appSessionId;
      if (providerSessionId) {
        const mapped = appSessionService.peekAppSessionIdByProviderSession(providerSessionId);
        if (mapped) {
          resolvedAppSessionId = mapped;
        }
      }

      if (providerSessionId && resolvedAppSessionId && providerSessionId !== resolvedAppSessionId) {
        const outgoing = rewritePayloadSessionId(
          {
            ...data,
            sessionId: resolvedAppSessionId,
            providerSessionId,
            appSessionId: resolvedAppSessionId,
          },
          resolvedAppSessionId,
          providerSessionId
        );
        writer.send(outgoing);
        return;
      }

      if (resolvedAppSessionId && !data.appSessionId) {
        writer.send({ ...data, appSessionId: resolvedAppSessionId });
        return;
      }

      writer.send(data);
    },
    setSessionId: (sessionId: string) => writer.setSessionId(sessionId),
    getSessionId: () => writer.getSessionId(),
  } as WebSocketWriter;

  return wrapped;
}

/**
 * Handle Cursor resume (backward compatibility)
 * @param data - The message data
 * @param writer - The WebSocket writer
 */
async function handleCursorResume(data: CursorResumeData, writer: WebSocketWriter): Promise<void> {
  console.log('[DEBUG] Cursor resume session (compat):', data.sessionId);
  await spawnCursor(
    '',
    {
      sessionId: data.sessionId,
      resume: true,
      cwd: data.options?.cwd,
    },
    writer
  );
}

/**
 * Handle session abort requests
 * @param data - The message data
 * @param writer - The WebSocket writer
 */
async function handleAbortSession(data: AbortSessionData, writer: WebSocketWriter): Promise<void> {
  console.log('[DEBUG] Abort session request:', data.sessionId);
  const provider = data.provider || 'claude';
  let success: boolean;

  if (provider === 'cursor') {
    success = abortCursorSession(data.sessionId);
  } else if (provider === 'codex') {
    success = abortCodexSession(data.sessionId);
  } else {
    // Use Claude Agents SDK
    success = await abortClaudeSDKSession(data.sessionId);
  }

  writer.send({
    type: 'session.status',
    sessionId: data.sessionId,
    provider: provider === 'cursor' || provider === 'codex' ? provider : 'claude',
    isProcessing: false,
    timestamp: Date.now(),
  });

  if (!success) {
    writer.send({
      type: 'error',
      sessionId: data.sessionId,
      error: `Failed to abort ${provider} session`,
      timestamp: Date.now(),
    });
  }
}

/**
 * Handle permission response from UI
 * @param data - The message data
 */
function handlePermissionResponse(data: PermissionResponseData): void {
  // Relay UI approval decisions back into the SDK control flow.
  // This does not persist permissions; it only resolves the in-flight request,
  // introduced so the SDK can resume once the user clicks Allow/Deny.
  if (data.requestId) {
    resolveToolApproval(data.requestId, {
      allow: Boolean(data.allow),
      updatedInput: data.updatedInput,
      message: data.message,
      rememberEntry: typeof data.rememberEntry === 'string' ? data.rememberEntry : undefined,
    });
  }
}

/**
 * Handle Cursor abort requests
 * @param data - The message data
 * @param writer - The WebSocket writer
 */
function handleCursorAbort(data: CursorAbortData, writer: WebSocketWriter): void {
  console.log('[DEBUG] Abort Cursor session:', data.sessionId);
  const success = abortCursorSession(data.sessionId);
  writer.send({
    type: 'session.status',
    sessionId: data.sessionId,
    provider: 'cursor',
    isProcessing: false,
    timestamp: Date.now(),
  });

  if (!success) {
    writer.send({
      type: 'error',
      sessionId: data.sessionId,
      error: 'Failed to abort cursor session',
      timestamp: Date.now(),
    });
  }
}

/**
 * Handle session status check requests
 * @param data - The message data
 * @param writer - The WebSocket writer
 */
function handleCheckSessionStatus(data: CheckSessionStatusData, writer: WebSocketWriter): void {
  const provider = data.provider || 'claude';
  const sessionId = data.sessionId;
  let isActive: boolean;

  if (provider === 'cursor') {
    isActive = isCursorSessionActive(sessionId);
  } else if (provider === 'codex') {
    isActive = isCodexSessionActive(sessionId);
  } else {
    // Use Claude Agents SDK
    isActive = isClaudeSDKSessionActive(sessionId);
  }

  writer.send({
    type: 'session.status',
    sessionId,
    provider,
    isProcessing: isActive,
    timestamp: Date.now(),
  });
}

/**
 * Handle get active sessions requests
 * @param writer - The WebSocket writer
 */
function handleGetActiveSessions(writer: WebSocketWriter): void {
  const activeSessions = [
    ...getActiveClaudeSDKSessions().map((session) => ({
      provider: 'claude' as const,
      sessionId: session.sessionId,
      status: session.status,
      startTime: session.startTime,
      projectPath: session.projectPath ?? null,
      lastUserInput: session.lastUserInput ?? null,
    })),
    ...getActiveCursorSessions().map((sessionId) => ({
      provider: 'cursor' as const,
      sessionId,
    })),
    ...getActiveCodexSessions().map((session) => ({
      provider: 'codex' as const,
      sessionId: session.id,
      status: session.status,
      startedAt: session.startedAt,
    })),
  ];
  writer.send({
    type: 'sessions.active',
    sessions: activeSessions,
    timestamp: Date.now(),
  });
}
