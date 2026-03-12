/**
 * WebSocket Connection Manager
 *
 * Handles WebSocket server creation, connection lifecycle management,
 * session status tracking, and broadcasting utilities.
 */

import { WebSocketServer, WebSocket } from 'ws';

import { SESSION_STATUS } from '@server/index/config';
import { getConnectedClients, getPtySessionsMap, getWss, setWss } from '@server/index/shared-state';
import { authenticateWebSocket } from '@server/middleware/auth';
import appSessionRepository from '@server/repositories/app-session';
import {
  toWsEventFromClaude,
  toWsEventFromCursor,
  toWsEventFromCodex,
  toWsEventFromGeneric,
} from '@server/ws/adapters/index';
import { safeParseWsEvent } from '@shared/models/ws/validators';
import { isPlainRecord as isRecord } from '@shared/utils/record';

import type { UnknownRecord } from '@shared/models/core/common';
import type { WsEvent } from '@shared/models/ws/events';
import type { Server as HttpServer, IncomingMessage } from 'http';

function asRecord(value: unknown): UnknownRecord | null {
  return isRecord(value) ? value : null;
}

interface User {
  id: string | number;
  username: string;
}

interface AuthenticatedRequest extends IncomingMessage {
  user?: User;
}

interface SessionInfo {
  key: string;
  projectPath: string;
  sessionId: string;
  status: string;
  lastActivity: number;
  exitCode?: number;
}

// interface PtySession {
//   projectPath: string;
//   sessionId: string;
//   status: string;
//   lastActivity: number;
//   exitCode?: number;
// }

interface VerifyClientInfo {
  req: AuthenticatedRequest;
  origin?: string;
  secure?: boolean;
}

// interface WebSocketData {
//   type: string;
//   sessionId?: string;
//   session_id?: string;
//   appSessionId?: string;
//   providerSessionId?: string;
//   clientMessageId?: string;
//   provider?: string;
//   requestId?: string;
//   content?: string;
//   timestamp?: number;
//   data?: unknown;
//   error?: string;
//   success?: boolean;
//   isProcessing?: boolean;
//   sessions?: unknown;
//   extra?: UnknownRecord;
// }

type WsDebugDirection = 'in' | 'out';
type WsDebugIncludeMode = 'none' | 'metadata' | 'full';

function getWsDebugIncludeMode(): WsDebugIncludeMode {
  const enabled = process.env.CCUI_WS_DEBUG === '1';
  if (!enabled) return 'none';
  return process.env.CCUI_WS_DEBUG_INCLUDE_CONTENT === '1' ? 'full' : 'metadata';
}

function redactValue(value: unknown): unknown {
  if (typeof value === 'string') {
    // Avoid logging huge blobs by default.
    return value.length > 200 ? `${value.slice(0, 200)}…(truncated)` : value;
  }
  return value;
}

function toWsDebugMeta(data: unknown, include: WsDebugIncludeMode): unknown {
  if (include === 'none') return undefined;
  if (include === 'full') return data;

  // metadata-only: keep common routing keys, omit content-ish fields
  if (!data || typeof data !== 'object') return data;
  const obj = asRecord(data);
  if (!obj) return data;

  const type = typeof obj.type === 'string' ? obj.type : undefined;

  const meta: UnknownRecord = {
    type,
    sessionId: obj.sessionId ?? obj.session_id,
    provider: obj.provider,
    requestId: obj.requestId,
    allow: obj.allow,
    status: obj.status,
  };

  // Add lightweight, non-content metadata for common high-volume message types.
  // This is crucial for diagnosing timing/filtering issues without logging sensitive content.
  if (type === 'claude-response' || type === 'cursor-response') {
    const payload = asRecord(obj.data) ?? undefined;

    const messageLike =
      payload && typeof payload.message === 'object' && payload.message !== null
        ? (asRecord(payload.message) ?? payload)
        : payload;

    const payloadType = typeof messageLike?.type === 'string' ? messageLike.type : undefined;
    const payloadSubtype =
      typeof messageLike?.subtype === 'string' ? messageLike.subtype : undefined;
    const role = typeof messageLike?.role === 'string' ? messageLike.role : undefined;
    const session_id =
      typeof messageLike?.session_id === 'string' ? messageLike.session_id : undefined;

    const delta = asRecord(messageLike?.delta);
    meta.payload = {
      type: payloadType,
      subtype: payloadSubtype,
      role,
      session_id,
      hasDeltaText: typeof delta?.text === 'string',
      contentArrayLen: Array.isArray(messageLike?.content) ? messageLike.content.length : undefined,
      contentTypes: Array.isArray(messageLike?.content)
        ? (() => {
            const content = messageLike?.content;
            if (!Array.isArray(content)) return undefined;
            const items: unknown[] = content;
            return items
              .map((p) => {
                const record = asRecord(p);
                return record?.type;
              })
              .filter((v): v is string => typeof v === 'string')
              .slice(0, 10);
          })()
        : undefined,
    };
  }

  if (type?.startsWith('claude-permission-')) {
    const payload = asRecord(obj.data) ?? undefined;
    meta.payload = {
      toolName: typeof payload?.toolName === 'string' ? payload.toolName : payload?.toolName,
      hasInput: payload ? 'input' in payload : false,
    };
  }

  // Keep a stable list of other keys for debugging without dumping payloads.
  const keys = Object.keys(obj).sort();
  meta.keys = keys;
  return meta;
}

function logWsDebug(direction: WsDebugDirection, connectionId: number, data: unknown): void {
  const include = getWsDebugIncludeMode();
  if (include === 'none') return;

  const record = {
    ts: new Date().toISOString(),
    direction,
    connectionId,
    data: toWsDebugMeta(data, include),
  };

  // Use a single-line JSON record; users can `tee` it and parse later.
  // Prefix makes it easy to grep without breaking JSON parsing (strip prefix if needed).
  console.log(
    '[WSDBG]',
    JSON.stringify(record, (_k, v) => redactValue(v))
  );
}

/**
 * Helper function to detect session status from output
 * @param output - The output to analyze
 * @param currentStatus - The current session status
 * @returns The detected session status
 */
export function detectSessionStatus(output: string, currentStatus: string): string {
  // Check for waiting input patterns (Claude Code prompts)
  const waitingPatterns = [
    /❯\s*$/, // Claude prompt
    />\s*$/, // Generic prompt
    /\[Y\/n\]/i, // Yes/No confirmation
    /\[y\/N\]/i, // No/Yes confirmation
    /\(yes\/no\)/i, // yes/no prompt
    /Allow\?/i, // Permission prompt
    /Continue\?/i, // Continue prompt
    /Proceed\?/i, // Proceed prompt
    /Press Enter/i, // Press enter prompt
    /waiting for input/i, // Explicit waiting
  ];

  // Check for running patterns
  const runningPatterns = [
    /⠋|⠙|⠹|⠸|⠼|⠴|⠦|⠧|⠇|⠏/, // Spinner characters
    /Thinking/i,
    /Processing/i,
    /Executing/i,
    /Reading|Writing|Searching/i,
    /\.\.\./, // Ellipsis indicating progress
  ];

  // Check waiting patterns first (higher priority)
  for (const pattern of waitingPatterns) {
    if (pattern.test(output)) {
      return SESSION_STATUS.WAITING_INPUT;
    }
  }

  // Check running patterns
  for (const pattern of runningPatterns) {
    if (pattern.test(output)) {
      return SESSION_STATUS.RUNNING;
    }
  }

  // Default to current status or idle
  return currentStatus || SESSION_STATUS.IDLE;
}

/**
 * Get active PTY sessions info for API/broadcast
 * @returns Array of session info objects with app_session_id instead of provider_session_id
 */
export async function getActiveSessions(): Promise<SessionInfo[]> {
  const ptySessionsMap = getPtySessionsMap();
  const sessions: SessionInfo[] = [];
  for (const [key, sessionInfo] of ptySessionsMap) {
    const session = asRecord(sessionInfo);
    const projectPath = typeof session?.projectPath === 'string' ? session.projectPath : '';
    const providerSessionId = typeof session?.sessionId === 'string' ? session.sessionId : '';
    const status = typeof session?.status === 'string' ? session.status : 'idle';
    const lastActivity =
      typeof session?.lastActivity === 'number' ? session.lastActivity : Date.now();
    const exitCode = typeof session?.exitCode === 'number' ? session.exitCode : undefined;

    // Convert provider_session_id to app_session_id
    let sessionId = providerSessionId;
    if (providerSessionId) {
      const appSession = await appSessionRepository.findByProviderSessionId(providerSessionId);
      if (appSession) {
        sessionId = appSession.app_session_id;
      }
    }

    sessions.push({
      key,
      projectPath,
      sessionId,
      status,
      lastActivity,
      exitCode,
    });
  }
  return sessions;
}

/**
 * Broadcast session status to all connected WebSocket clients
 */
export async function broadcastSessionStatus(): Promise<void> {
  const wss = getWss();
  if (!wss) return;

  const sessions = await getActiveSessions();
  const contractEvent: WsEvent = {
    type: 'sessions.active',
    sessions: sessions
      .filter((session) => Boolean(session.sessionId))
      .map((session) => ({
        provider: 'claude',
        sessionId: session.sessionId,
        status: session.status,
        projectPath: session.projectPath || null,
        startTime: session.lastActivity,
      })),
    timestamp: Date.now(),
  };

  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(
        JSON.stringify({
          ...contractEvent,
          _contract: true,
        })
      );
    }
  });
}

/**
 * WebSocket Writer - Wrapper for WebSocket to match SSEStreamWriter interface
 * Broadcasts session-related messages to all connected clients for multi-window support
 */
export class WebSocketWriter {
  private ws: WebSocket;
  private sessionId: string | null = null;
  private connectionId: number;
  public readonly isWebSocketWriter = true; // Marker for transport detection

  private static nextConnectionId = 1;

  /**
   * @param ws - The WebSocket connection
   */
  constructor(ws: WebSocket) {
    this.ws = ws;
    this.connectionId = WebSocketWriter.nextConnectionId++;
  }

  /**
   * Send data to connected clients
   * @param data - The data to send
   */
  send(data: unknown): void {
    const connectedClients = getConnectedClients();

    // Messages that should be broadcast to all clients for multi-window synchronization.
    // In contract-first mode this is based on the emitted contract event types.
    const broadcastEventTypes = new Set([
      'chat.delta',
      'chat.message',
      'chat.tool_call',
      'chat.tool_result',
      'session.status',
      'session.created',
      'token.budget',
      'projects.updated',
      'sessions.active',
      'permission.request',
      'permission.cancelled',
      'permission.auto_allowed',
      'permission.auto_denied',
      'permission.timeout_fallback',
      'system.progress',
      'error',
    ]);

    logWsDebug('out', this.connectionId, data);

    // Transform to contract events and emit.
    let contractEvents: WsEvent[] = [];

    const alreadyContract = safeParseWsEvent(data);
    if (alreadyContract.success) {
      contractEvents = [alreadyContract.data];
    } else {
      const type = isRecord(data) && typeof data.type === 'string' ? data.type : undefined;
      if (typeof type !== 'string') {
        return;
      }

      if (type.startsWith('claude-')) {
        contractEvents = toWsEventFromClaude(data);
      } else if (type.startsWith('cursor-')) {
        contractEvents = toWsEventFromCursor(data);
      } else if (type.startsWith('codex-')) {
        contractEvents = toWsEventFromCodex(data);
      } else {
        contractEvents = toWsEventFromGeneric(data);
      }
    }

    contractEvents.forEach((contractEvent) => {
      const contractMessage = JSON.stringify({
        ...contractEvent,
        _contract: true, // Marker to distinguish contract events
      });

      logWsDebug('out', this.connectionId, contractEvent);

      if (broadcastEventTypes.has(contractEvent.type)) {
        // Broadcast to all clients
        connectedClients.forEach((client) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(contractMessage);
          }
        });
      } else {
        // Send only to the originating client
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(contractMessage);
        }
      }
    });
  }

  /**
   * Set the session ID for this writer
   * @param sessionId - The session ID
   */
  setSessionId(sessionId: string): void {
    this.sessionId = sessionId;
  }

  /**
   * Get the session ID for this writer
   * @returns The session ID
   */
  getSessionId(): string | null {
    return this.sessionId;
  }
}

/**
 * Create and configure the WebSocket server
 * @param server - The HTTP server to attach to
 * @param handleChatConnection - Handler for chat connections
 * @param handleShellConnection - Handler for shell connections
 * @returns The configured WebSocket server
 */
export function createWebSocketServer(
  server: HttpServer,
  handleChatConnection: (ws: WebSocket) => void,
  handleShellConnection: (ws: WebSocket) => void
): WebSocketServer {
  const wss = new WebSocketServer({
    server,
    verifyClient: (info: VerifyClientInfo): boolean => {
      console.log('WebSocket connection attempt to:', info.req.url);

      // Platform mode: always allow connection
      if (process.env.VITE_IS_PLATFORM === 'true') {
        const user = authenticateWebSocket(''); // Platform mode handles empty string
        if (!user) {
          console.log('[WARN] Platform mode: No user found in database');
          return false;
        }
        // Map JwtPayload to User interface
        info.req.user = {
          id: user.userId,
          username: user.username,
        } as User;
        console.log('[OK] Platform mode WebSocket authenticated for user:', user.username);
        return true;
      }

      // Normal mode: verify token
      // Extract token from query parameters or headers
      const url = new URL(info.req.url!, 'http://localhost');
      const token = url.searchParams.get('token') || info.req.headers.authorization?.split(' ')[1];

      // Verify token
      const user = authenticateWebSocket(token || '');
      if (!user) {
        console.log('[WARN] WebSocket authentication failed');
        return false;
      }

      // Store user info in the request for later use
      // Map JwtPayload to User interface
      info.req.user = {
        id: user.userId,
        username: user.username,
      } as User;
      console.log('[OK] WebSocket authenticated for user:', user.username);
      return true;
    },
  });

  setWss(wss);

  // WebSocket connection handler that routes based on URL path
  wss.on('connection', (ws: WebSocket, request: AuthenticatedRequest) => {
    const url = request.url;
    console.log('[INFO] Client connected to:', url);

    // Parse URL to get pathname without query parameters
    const urlObj = new URL(url!, 'http://localhost');
    const pathname = urlObj.pathname;

    if (pathname === '/shell') {
      handleShellConnection(ws);
    } else if (pathname === '/ws') {
      handleChatConnection(ws);
    } else {
      console.log('[WARN] Unknown WebSocket path:', pathname);
      ws.close();
    }
  });

  return wss;
}
