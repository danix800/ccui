/**
 * WebSocket Chat Handler
 *
 * Handles chat WebSocket connections for Claude, Cursor, and Codex interactions.
 * Processes commands, manages sessions, and handles permission requests.
 */

import { WebSocket } from 'ws';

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

import { getConnectedClients } from './shared-state.js';
import { WebSocketWriter } from './ws-connection-manager.js';

interface MessageData {
  type: string;
  command?: string;
  options?: any;
  sessionId?: string;
  provider?: string;
  requestId?: string;
  allow?: boolean;
  updatedInput?: any;
  message?: string;
  rememberEntry?: any;
}

interface ClaudeCommandData {
  type: 'claude-command';
  command?: string;
  options?: {
    projectPath?: string;
    sessionId?: string;
    [key: string]: any;
  };
}

interface CursorCommandData {
  type: 'cursor-command';
  command?: string;
  options?: {
    cwd?: string;
    sessionId?: string;
    model?: string;
    [key: string]: any;
  };
}

interface CodexCommandData {
  type: 'codex-command';
  command?: string;
  options?: {
    projectPath?: string;
    cwd?: string;
    sessionId?: string;
    model?: string;
    [key: string]: any;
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
  updatedInput?: any;
  message?: string;
  rememberEntry?: any;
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

      const data: MessageData = JSON.parse(raw);

      if (data.type === 'claude-command') {
        await handleClaudeCommand(data as ClaudeCommandData, writer, connectedClients);
      } else if (data.type === 'cursor-command') {
        await handleCursorCommand(data as CursorCommandData, writer);
      } else if (data.type === 'codex-command') {
        await handleCodexCommand(data as CodexCommandData, writer);
      } else if (data.type === 'cursor-resume') {
        await handleCursorResume(data as CursorResumeData, writer);
      } else if (data.type === 'abort-session') {
        await handleAbortSession(data as AbortSessionData, writer);
      } else if (data.type === 'claude-permission-response') {
        handlePermissionResponse(data as PermissionResponseData);
      } else if (data.type === 'cursor-abort') {
        handleCursorAbort(data as CursorAbortData, writer);
      } else if (data.type === 'check-session-status') {
        handleCheckSessionStatus(data as CheckSessionStatusData, writer);
      } else if (data.type === 'get-active-sessions') {
        handleGetActiveSessions(writer);
      }
    } catch (error: any) {
      console.error('[ERROR] Chat WebSocket error:', error.message);
      writer.send({
        type: 'error',
        error: error.message,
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
  writer: WebSocketWriter,
  connectedClients: Set<WebSocket>
): Promise<void> {
  console.log('[DEBUG] User message:', data.command || '[Continue/Resume]');
  console.log('Project:', data.options?.projectPath || 'Unknown');
  console.log('Session:', data.options?.sessionId ? 'Resume' : 'New');

  // Broadcast user message to all connected clients for multi-panel sync
  // This ensures observer panels (both in same tab and different windows) see the user's message
  if (data.command && data.options?.sessionId) {
    const userMessage = {
      type: 'user-message',
      sessionId: data.options.sessionId,
      content: data.command,
      timestamp: Date.now(),
    };
    const messageStr = JSON.stringify(userMessage);
    // Broadcast to ALL clients including sender (for same-tab split panels)
    connectedClients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(messageStr);
      }
    });
  }

  // Use Claude Agents SDK
  await queryClaudeSDK(data.command || '', data.options, writer as any);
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
  await spawnCursor(data.command || '', data.options, writer);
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
  await queryCodex(data.command || '', data.options, writer);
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
    type: 'session-aborted',
    sessionId: data.sessionId,
    provider,
    success,
  });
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
      rememberEntry: data.rememberEntry,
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
    type: 'session-aborted',
    sessionId: data.sessionId,
    provider: 'cursor',
    success,
  });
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
    type: 'session-status',
    sessionId,
    provider,
    isProcessing: isActive,
  });
}

/**
 * Handle get active sessions requests
 * @param writer - The WebSocket writer
 */
function handleGetActiveSessions(writer: WebSocketWriter): void {
  const activeSessions = {
    claude: getActiveClaudeSDKSessions(),
    cursor: getActiveCursorSessions(),
    codex: getActiveCodexSessions(),
  };
  writer.send({
    type: 'active-sessions',
    sessions: activeSessions,
  });
}
