/**
 * WebSocket Connection Manager
 *
 * Handles WebSocket server creation, connection lifecycle management,
 * session status tracking, and broadcasting utilities.
 *
 * Feature Flags:
 * - CCUI_WS_LEGACY_EMIT: Control legacy event emission (default: true)
 *   Set to 'false' to disable legacy event emission and only send contract events.
 *   This is useful for testing the new contract-based communication without legacy events.
 */

import { WebSocketServer, WebSocket } from 'ws';

import { authenticateWebSocket } from '../middleware/auth.js';
import {
  toWsEventFromClaude,
  toWsEventFromCursor,
  toWsEventFromCodex,
  toWsEventFromGeneric,
} from '../ws/adapters/index.js';

import { SESSION_STATUS } from './config.js';
import { getConnectedClients, getPtySessionsMap, getWss, setWss } from './shared-state.js';

import type { Server as HttpServer, IncomingMessage } from 'http';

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

interface PtySession {
  projectPath: string;
  sessionId: string;
  status: string;
  lastActivity: number;
  exitCode?: number;
}

interface VerifyClientInfo {
  req: AuthenticatedRequest;
  origin?: string;
  secure?: boolean;
}

interface WebSocketData {
  type: string;
  sessionId?: string;
  session_id?: string;
  provider?: string;
  requestId?: string;
  data?: unknown;
  error?: string;
  success?: boolean;
  isProcessing?: boolean;
  sessions?: unknown;
  extra?: Record<string, unknown>;
}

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
  const obj = data as Record<string, unknown>;

  const type = typeof obj.type === 'string' ? obj.type : undefined;

  const meta: Record<string, unknown> = {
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
    const payload =
      (obj.data && typeof obj.data === 'object'
        ? (obj.data as Record<string, unknown>)
        : undefined) ?? undefined;

    const messageLike =
      payload && typeof payload.message === 'object' && payload.message !== null
        ? (payload.message as Record<string, unknown>)
        : payload;

    const payloadType = typeof messageLike?.type === 'string' ? messageLike.type : undefined;
    const payloadSubtype =
      typeof messageLike?.subtype === 'string' ? messageLike.subtype : undefined;
    const role = typeof messageLike?.role === 'string' ? messageLike.role : undefined;
    const session_id =
      typeof messageLike?.session_id === 'string' ? messageLike.session_id : undefined;

    meta.payload = {
      type: payloadType,
      subtype: payloadSubtype,
      role,
      session_id,
      hasDeltaText:
        Boolean(
          messageLike &&
          typeof messageLike === 'object' &&
          (messageLike as Record<string, unknown>).delta &&
          typeof (messageLike as Record<string, unknown>).delta === 'object' &&
          (messageLike as Record<string, unknown>).delta !== null &&
          typeof ((messageLike as Record<string, unknown>).delta as Record<string, unknown>)
            .text === 'string'
        ) || false,
      contentArrayLen: Array.isArray(messageLike?.content) ? messageLike.content.length : undefined,
      contentTypes: Array.isArray(messageLike?.content)
        ? (messageLike.content as unknown[])
            .map((p) =>
              p && typeof p === 'object' ? (p as Record<string, unknown>).type : undefined
            )
            .filter((v): v is string => typeof v === 'string')
            .slice(0, 10)
        : undefined,
    };
  }

  if (type?.startsWith('claude-permission-')) {
    const payload =
      obj.data && typeof obj.data === 'object' ? (obj.data as Record<string, unknown>) : undefined;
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
 * @returns Array of session info objects
 */
export function getActiveSessions(): SessionInfo[] {
  const ptySessionsMap = getPtySessionsMap();
  const sessions: SessionInfo[] = [];
  for (const [key, sessionInfo] of ptySessionsMap) {
    // Cast PtySessionInfo to PtySession for compatibility
    const session = sessionInfo as any as PtySession;
    sessions.push({
      key,
      projectPath: session.projectPath || '',
      sessionId: session.sessionId || '',
      status: session.status || 'idle',
      lastActivity: session.lastActivity || Date.now(),
      exitCode: session.exitCode,
    });
  }
  return sessions;
}

/**
 * Broadcast session status to all connected WebSocket clients
 */
export function broadcastSessionStatus(): void {
  const wss = getWss();
  if (!wss) return;

  const sessions = getActiveSessions();
  const legacyData = {
    type: 'session_status',
    sessions,
  };

  // Check feature flag for legacy event emission
  const enableLegacyEmit = process.env.CCUI_WS_LEGACY_EMIT !== 'false';

  // Dual-emit: legacy + contract events
  const legacyMessage = JSON.stringify(legacyData);

  // Transform to contract events
  const contractEvents = toWsEventFromGeneric(legacyData);

  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      // Send legacy format if enabled
      if (enableLegacyEmit) {
        client.send(legacyMessage);
      }

      // Send contract events with marker
      contractEvents.forEach((contractEvent) => {
        const contractMessage = JSON.stringify({
          ...contractEvent,
          _contract: true,
        });
        client.send(contractMessage);
      });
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
  send(data: WebSocketData): void {
    const connectedClients = getConnectedClients();
    // Messages that should be broadcast to all clients for multi-window synchronization
    const broadcastTypes = [
      'session-created',
      'claude-response',
      'claude-complete',
      'claude-error',
      'token-budget',
      'claude-permission-request',
      'claude-permission-cancelled',
      'claude-permission-auto-allowed',
      'claude-permission-auto-denied',
      'claude-permission-timeout-fallback',
      'session-aborted',
      'session-status',
    ];

    const message = JSON.stringify(data);

    logWsDebug('out', this.connectionId, data);

    // Check feature flag for legacy event emission
    const enableLegacyEmit = process.env.CCUI_WS_LEGACY_EMIT !== 'false';

    // DUAL-EMIT STRATEGY: Emit both legacy and contract events
    // Step 1: Emit legacy event (backward compatibility)
    if (enableLegacyEmit) {
      if (broadcastTypes.includes(data.type)) {
        // Broadcast to all connected clients
        connectedClients.forEach((client) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(message);
          }
        });
      } else {
        // Send only to the originating client
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(message);
        }
      }
    }

    // Step 2: Transform to contract events and emit with 'ws:' prefix
    let contractEvents;
    if (
      data.type.startsWith('claude-') ||
      data.type === 'token-budget' ||
      data.type === 'user-message'
    ) {
      contractEvents = toWsEventFromClaude(data);
    } else if (data.type.startsWith('cursor-')) {
      contractEvents = toWsEventFromCursor(data);
    } else if (data.type.startsWith('codex-')) {
      contractEvents = toWsEventFromCodex(data);
    } else {
      contractEvents = toWsEventFromGeneric(data);
    }

    // Emit contract events with 'ws:' prefix to distinguish from legacy
    contractEvents.forEach((contractEvent) => {
      const contractMessage = JSON.stringify({
        ...contractEvent,
        _contract: true, // Marker to distinguish contract events
      });

      logWsDebug('out', this.connectionId, contractEvent);

      if (broadcastTypes.includes(data.type)) {
        // Broadcast contract events to all clients
        connectedClients.forEach((client) => {
          if (client.readyState === WebSocket.OPEN) {
            client.send(contractMessage);
          }
        });
      } else {
        // Send contract events only to the originating client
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
          id: (user as any).userId || (user as any).id || '',
          username: (user as any).username || '',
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
        id: (user as any).userId || (user as any).id || '',
        username: (user as any).username || '',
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
