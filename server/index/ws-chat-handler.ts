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
  getPendingPermissionRequests,
} from '@server/claude-sdk';
import {
  spawnCursor,
  abortCursorSession,
  isCursorSessionActive,
  getActiveCursorSessions,
} from '@server/cursor-cli';
import { sessionMetadataDb } from '@server/database/db';
import {
  abortDshAcpSession,
  DshAcpUnavailableError,
  getActiveDshAcpSessions,
  isDshAcpSessionActive,
  resolveDshPermission,
  runDshAcp,
} from '@server/dsh-acp';
import { runDsh, abortDshSession, isDshSessionActive, getActiveDshSessions } from '@server/dsh-cli';
import { getConnectedClients } from '@server/index/shared-state';
import { WebSocketWriter } from '@server/index/ws-connection-manager';
import {
  queryCodex,
  abortCodexSession,
  isCodexSessionActive,
  getActiveCodexSessions,
} from '@server/openai-codex';
import {
  runOpencode,
  runOpencodeServe,
  abortOpencodeSession,
  isOpencodeSessionActive,
  getActiveOpencodeSessions,
} from '@server/opencode-cli';
import { replyToPermission as replyToOpencodePermission } from '@server/opencode-serve';
import { invalidateOpencodeSessionCache } from '@server/projects/opencode-sessions';
import knowledgeRepo from '@server/repositories/knowledge';
import appSessionService from '@server/services/app-session-service';
import { createLogger } from '@server/utils/logger';
import { safeParseWsCommand } from '@shared/models/ws/commands';
import { isRecord } from '@shared/utils/record';
import { stripVideoMarkers } from '@shared/utils/video-markers';

import type { DbToolsSettings } from '@server/database/sessions';
import type { PermissionPolicy } from '@server/domain/session/permission-policy';
import type { UnknownRecord } from '@shared/models/core/common';
import type { WsCommand } from '@shared/models/ws/commands';
import type { WebSocket } from 'ws';

const log = createLogger(import.meta.url);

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

type ClaudeCommandData = Extract<WsCommand, { type: 'claude-command' }>;

type CursorCommandData = Extract<WsCommand, { type: 'cursor-command' }>;

type CodexCommandData = Extract<WsCommand, { type: 'codex-command' }>;

type OpencodeCommandData = Extract<WsCommand, { type: 'opencode-command' }>;

type DshCommandData = Extract<WsCommand, { type: 'dsh-command' }>;

type CursorResumeData = Extract<WsCommand, { type: 'cursor-resume' }>;

type AbortSessionData = Extract<WsCommand, { type: 'abort-session' }>;

type PermissionResponseData = Extract<WsCommand, { type: 'claude-permission-response' }>;

type CursorAbortData = Extract<WsCommand, { type: 'cursor-abort' }>;

type CheckSessionStatusData = Extract<WsCommand, { type: 'check-session-status' }>;

/**
 * Handle chat WebSocket connections
 * @param ws - The WebSocket connection
 */
export function handleChatConnection(ws: WebSocket): void {
  log.info('Chat WebSocket connected');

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
        log.debug(JSON.stringify({ ts: new Date().toISOString(), direction: 'in', ...meta }));
      }

      const parsed: unknown = JSON.parse(raw);
      const result = safeParseWsCommand(parsed);
      if (!result.success) return;
      const data = result.data;

      switch (data.type) {
        case 'claude-command':
          await handleClaudeCommand(data, writer);
          break;
        case 'cursor-command':
          await handleCursorCommand(data, writer);
          break;
        case 'codex-command':
          await handleCodexCommand(data, writer);
          break;
        case 'opencode-command':
          await handleOpencodeCommand(data, writer);
          break;
        case 'dsh-command':
          await handleDshCommand(data, writer);
          break;
        case 'cursor-resume':
          await handleCursorResume(data, writer);
          break;
        case 'abort-session':
          await handleAbortSession(data, writer);
          break;
        case 'claude-permission-response':
          handlePermissionResponse(data);
          break;
        case 'cursor-abort':
          handleCursorAbort(data, writer);
          break;
        case 'check-session-status':
          await handleCheckSessionStatus(data, writer);
          break;
        case 'get-active-sessions':
          handleGetActiveSessions(writer);
          break;
      }
    } catch (error: unknown) {
      log.error(`Chat WebSocket error: ${getErrorMessage(error)}`);
      writer.send({
        type: 'error',
        error: getErrorMessage(error),
      });
    }
  });

  ws.on('close', () => {
    log.debug('Chat client disconnected');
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
  log.debug(`User message: ${data.command || '[Continue/Resume]'}`);
  log.debug(`Project: ${data.options?.projectPath || 'Unknown'}`);
  log.debug(`Session: ${data.options?.sessionId ? 'Resume' : 'New'}`);
  if (data.options?.images) {
    const imgs = data.options.images as Record<string, unknown>[];
    log.debug(
      `Images received: ${imgs.length}, first image keys: ${imgs.length > 0 ? Object.keys(imgs[0]).join(', ') : '(none)'}`
    );
  }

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

  // Create session links from linkedSessionIds (best-effort, first message only)
  const linkedSessionIds = options.linkedSessionIds;
  if (
    appSessionId &&
    Array.isArray(linkedSessionIds) &&
    linkedSessionIds.length > 0 &&
    !options.sessionId
  ) {
    let linked = 0;
    for (const srcId of linkedSessionIds) {
      if (typeof srcId === 'string' && srcId.startsWith('app-') && srcId !== appSessionId) {
        knowledgeRepo.insertSessionLink(srcId, appSessionId, 'manual');
        knowledgeRepo.insertSessionLink(appSessionId, srcId, 'manual');
        linked++;
      }
    }
    if (linked > 0) {
      log.info('Session links created from WS linkedSessionIds', {
        session: appSessionId.slice(0, 16),
        linkedCount: linked,
      });
    }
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
  // Strip video metadata markers from display content — they are only needed
  // in the raw command for JSONL persistence, not for the chat bubble.
  if (data.command && (data.options?.sessionId || appSessionId)) {
    const displayCommand = stripVideoMarkers(data.command);
    writer.send({
      type: 'chat.message',
      role: 'user',
      sessionId: appSessionId || data.options?.sessionId,
      content: displayCommand,
      timestamp: Date.now(),
      clientMessageId: options.clientMessageId,
    });
  }

  // Use Claude Agents SDK
  options.appSessionId = appSessionId || undefined;
  const wrappedWriter = wrapWriterWithAppSession(writer, appSessionId, provider, {
    toolsSettings: options.toolsSettings as WrapWriterOptions['toolsSettings'],
    permissionPolicy: options.permissionMode
      ? ({ mode: options.permissionMode as string } as WrapWriterOptions['permissionPolicy'])
      : (options.permissionPolicy as WrapWriterOptions['permissionPolicy']) || null,
    model: typeof options.model === 'string' ? options.model : null,
    projectPath: typeof projectPath === 'string' ? projectPath : null,
  });
  await queryClaudeSDK(data.command || '', options, wrappedWriter);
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
  log.debug(`Cursor message: ${data.command || '[Continue/Resume]'}`);
  log.debug(`Project: ${data.options?.cwd || 'Unknown'}`);
  log.debug(`Session: ${data.options?.sessionId ? 'Resume' : 'New'}`);
  log.debug(`Model: ${data.options?.model || 'default'}`);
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
  await spawnCursor(data.command || '', options, wrappedWriter);
}

/**
 * Handle Codex command messages
 * @param data - The message data
 * @param writer - The WebSocket writer
 */
async function handleCodexCommand(data: CodexCommandData, writer: WebSocketWriter): Promise<void> {
  log.debug(`Codex message: ${data.command || '[Continue/Resume]'}`);
  log.debug(`Project: ${data.options?.projectPath || data.options?.cwd || 'Unknown'}`);
  log.debug(`Session: ${data.options?.sessionId ? 'Resume' : 'New'}`);
  log.debug(`Model: ${data.options?.model || 'default'}`);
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
  await queryCodex(data.command || '', options, wrappedWriter);
}

async function handleOpencodeCommand(
  data: OpencodeCommandData,
  writer: WebSocketWriter
): Promise<void> {
  log.debug(`OpenCode message: ${data.command || '[Continue/Resume]'}`);
  log.debug(`Project: ${data.options?.projectPath || data.options?.cwd || 'Unknown'}`);
  log.debug(`Session: ${data.options?.sessionId ? 'Resume' : 'New'}`);
  log.debug(`Model: ${data.options?.model || 'default'}`);

  const options = (data.options ??= {});
  const appSessionId = options.appSessionId;
  const projectPath = options.projectPath || options.cwd;
  const provider = 'opencode';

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
    const providerSessionId =
      await appSessionService.resolveProviderSessionIdByAppSession(appSessionId);
    if (providerSessionId) {
      options.sessionId = providerSessionId;
    }
  }

  if (typeof options.model !== 'string' || options.model.trim().length === 0) {
    options.model = 'openai/gpt-5.3-codex';
  }

  if (typeof options.sessionId === 'string' && options.sessionId) {
    invalidateOpencodeSessionCache(options.sessionId);
  }

  const wrappedWriter = wrapWriterWithAppSession(writer, appSessionId, provider);

  // Use serve mode for interactive permission support.
  // Falls back to `run` mode if serve startup fails.
  try {
    await runOpencodeServe(data.command || '', options, wrappedWriter, appSessionId);
  } catch (serveError: unknown) {
    const msg = serveError instanceof Error ? serveError.message : String(serveError);
    log.warn(`[OpenCode] Serve mode failed, falling back to run mode. Error: ${msg}`);
    await runOpencode(data.command || '', options, wrappedWriter);
  }
}

async function handleDshCommand(data: DshCommandData, writer: WebSocketWriter): Promise<void> {
  log.debug(`DSH message: ${data.command || '[Continue/Resume]'}`);
  log.debug(`Project: ${data.options?.projectPath || data.options?.cwd || 'Unknown'}`);
  log.debug(`Session: ${data.options?.sessionId ? 'Resume' : 'New'}`);
  log.debug(`Model: ${data.options?.model || 'default'}`);

  const options = (data.options ??= {});
  const appSessionId = options.appSessionId;
  const projectPath = options.projectPath || options.cwd;
  const provider = 'dsh';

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
    const providerSessionId =
      await appSessionService.resolveProviderSessionIdByAppSession(appSessionId);
    if (providerSessionId) {
      options.sessionId = providerSessionId;
    }
  }

  const wrappedWriter = wrapWriterWithAppSession(writer, appSessionId, provider);

  // Prefer ACP: it is the only dsh surface that can surface permission prompts.
  // Fall back to the headless profile when ACP cannot boot at all.
  try {
    await runDshAcp(data.command || '', options, wrappedWriter);
  } catch (error: unknown) {
    if (error instanceof DshAcpUnavailableError) {
      log.warn(`dsh ACP unavailable, falling back to headless: ${getErrorMessage(error)}`);
      warnAcpFallbackOnce(wrappedWriter);
      try {
        await runDsh(data.command || '', options, wrappedWriter);
      } catch (fallbackError: unknown) {
        log.debug(`DSH headless fallback ended: ${getErrorMessage(fallbackError)}`);
      }
      return;
    }

    // Both runtimes already emit a user-facing error and a terminal status, so
    // swallow the rejection to avoid a duplicate bubble from the outer handler.
    log.debug(`DSH run ended with an error (already reported): ${getErrorMessage(error)}`);
  }
}

/** Signal the degraded mode at most once per server process. */
let acpFallbackWarned = false;
function warnAcpFallbackOnce(writer: WebSocketWriter): void {
  if (acpFallbackWarned) return;
  acpFallbackWarned = true;
  writer.send({
    type: 'error',
    error:
      'dsh ACP could not start; fell back to the headless runtime, which cannot prompt for permissions. Check the server log for details.',
    timestamp: Date.now(),
  });
}

async function resolveProviderSessionId(sessionId: string): Promise<string> {
  if (!sessionId.startsWith('app-')) return sessionId;
  const providerSessionId = await appSessionService.resolveProviderSessionIdByAppSession(sessionId);
  return providerSessionId || sessionId;
}

function resolveStatusProvider(
  provider: string
): 'claude' | 'cursor' | 'codex' | 'opencode' | 'dsh' {
  if (
    provider === 'cursor' ||
    provider === 'codex' ||
    provider === 'opencode' ||
    provider === 'dsh'
  ) {
    return provider;
  }
  return 'claude';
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

interface WrapWriterOptions {
  toolsSettings?: DbToolsSettings | null;
  permissionPolicy?: PermissionPolicy | null;
  model?: string | null;
  projectPath?: string | null;
}

function wrapWriterWithAppSession(
  writer: WebSocketWriter,
  appSessionId?: string,
  provider?: string,
  wrapOptions?: WrapWriterOptions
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

        // Persist toolsSettings to database for send_msg resume path
        if (wrapOptions?.toolsSettings && wrapOptions.projectPath) {
          try {
            // Only persist permission-related fields, not UI cruft like projectSortOrder
            const ts = wrapOptions.toolsSettings as Record<string, unknown>;
            const cleanToolsSettings = {
              allowedTools: (Array.isArray(ts.allowedTools) ? ts.allowedTools : []) as string[],
              disallowedTools: (Array.isArray(ts.disallowedTools)
                ? ts.disallowedTools
                : []) as string[],
              skipPermissions: Boolean(ts.skipPermissions),
            };
            sessionMetadataDb.saveSessionMetadata(providerSessionId, wrapOptions.projectPath, {
              permissionPolicy: wrapOptions.permissionPolicy || null,
              toolsSettings: cleanToolsSettings,
              model: wrapOptions.model || null,
            });
          } catch (err) {
            log.warn('failed to persist toolsSettings for WS session', { err });
          }
        }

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
  log.debug(`Cursor resume session (compat): ${data.sessionId}`);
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
  log.debug(`Abort session request: ${data.sessionId}`);
  const provider = data.provider || 'claude';
  const resolvedSessionId = await resolveProviderSessionId(data.sessionId);
  let success: boolean;

  if (provider === 'cursor') {
    success = abortCursorSession(resolvedSessionId);
  } else if (provider === 'codex') {
    success = abortCodexSession(resolvedSessionId);
  } else if (provider === 'opencode') {
    success = abortOpencodeSession(resolvedSessionId);
  } else if (provider === 'dsh') {
    success = abortDshAcpSession(resolvedSessionId) || abortDshSession(resolvedSessionId);
  } else {
    // Use Claude Agents SDK
    success = await abortClaudeSDKSession(resolvedSessionId);
  }

  writer.send({
    type: 'session.status',
    sessionId: data.sessionId,
    provider: resolveStatusProvider(provider),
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
    // dsh ACP permission requests are answered over their JSON-RPC channel.
    if (resolveDshPermission(data.requestId, Boolean(data.allow))) {
      return;
    }

    // OpenCode serve permission requests use 'per_' prefix.
    if (data.requestId.startsWith('per_')) {
      const reply = data.allow ? 'once' : 'reject';
      const rememberEntry = typeof data.rememberEntry === 'string' ? data.rememberEntry : undefined;
      const finalReply = data.allow && rememberEntry ? 'always' : reply;
      void replyToOpencodePermission(
        data.requestId,
        finalReply as 'once' | 'always' | 'reject',
        typeof data.message === 'string' ? data.message : undefined
      );
      return;
    }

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
  log.debug(`Abort Cursor session: ${data.sessionId}`);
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
async function handleCheckSessionStatus(
  data: CheckSessionStatusData,
  writer: WebSocketWriter
): Promise<void> {
  const provider = data.provider || 'claude';
  const sessionId = data.sessionId;
  const resolvedSessionId = await resolveProviderSessionId(sessionId);
  let isActive: boolean;

  if (provider === 'cursor') {
    isActive = isCursorSessionActive(resolvedSessionId);
  } else if (provider === 'codex') {
    isActive = isCodexSessionActive(resolvedSessionId);
  } else if (provider === 'opencode') {
    isActive = isOpencodeSessionActive(resolvedSessionId);
  } else if (provider === 'dsh') {
    isActive = isDshAcpSessionActive(resolvedSessionId) || isDshSessionActive(resolvedSessionId);
  } else {
    // Use Claude Agents SDK
    isActive = isClaudeSDKSessionActive(resolvedSessionId);
  }

  writer.send({
    type: 'session.status',
    sessionId,
    provider,
    isProcessing: isActive,
    timestamp: Date.now(),
  });

  // Re-emit any pending permission requests for this session so the frontend
  // can restore the submit button after page refresh, WebSocket reconnect, or
  // session switching.
  // Check both the app session ID and the resolved provider session ID since
  // the metadata may be stored under either depending on the session setup.
  const seen = new Set<string>();
  const pendingRequests = [
    ...getPendingPermissionRequests(sessionId),
    ...(resolvedSessionId !== sessionId ? getPendingPermissionRequests(resolvedSessionId) : []),
  ];
  for (const req of pendingRequests) {
    if (seen.has(req.requestId)) continue;
    seen.add(req.requestId);
    writer.send({
      type: 'claude-permission-request',
      requestId: req.requestId,
      toolName: req.toolName,
      input: req.input,
      sessionId: sessionId, // Always use the app session ID for the frontend
    });
  }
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
    ...getActiveOpencodeSessions().map((session) => ({
      provider: 'opencode' as const,
      sessionId: session.id,
      status: session.status,
      startedAt: session.startedAt,
      projectPath: session.projectPath,
      lastUserInput: session.lastUserInput,
    })),
    ...getActiveDshSessions().map((session) => ({
      provider: 'dsh' as const,
      sessionId: session.id,
      status: session.status,
      startedAt: session.startedAt,
      projectPath: session.projectPath,
      lastUserInput: session.lastUserInput,
    })),
    ...getActiveDshAcpSessions().map((session) => ({
      provider: 'dsh' as const,
      sessionId: session.id,
      status: session.status,
      startedAt: session.startedAt,
      projectPath: session.projectPath,
      lastUserInput: session.lastUserInput,
    })),
  ];
  writer.send({
    type: 'sessions.active',
    sessions: activeSessions,
    timestamp: Date.now(),
  });
}
