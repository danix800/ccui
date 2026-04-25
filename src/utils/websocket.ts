import { useState, useEffect, useRef, useCallback, useSyncExternalStore } from 'react';

import { createLogger } from '@/utils/logger';
import { safeParseWsEvent, type WsCommand, type WsEvent } from '@shared/models';

const log = createLogger('websocket');

export type InboundWsEventWithMeta = WsEvent & { _receivedAt: number };

export interface ExtendedWebSocket extends WebSocket {
  onMessage?: (handler: (event: MessageEvent) => void) => () => void;
  sendMessage?: (message: WsCommand) => void;
}

export interface UseWebSocketReturn {
  ws: WebSocket | null;
  sendMessage: (message: WsCommand) => void;
  isConnected: boolean;
}

// ===================== External Messages Store =====================
// Messages are stored outside React state to avoid cascading re-renders
// on every WebSocket message. Components that need messages use
// `useWsMessages()` which subscribes via `useSyncExternalStore`.

let wsMessages: InboundWsEventWithMeta[] = [];
const wsMessageListeners = new Set<() => void>();

function wsMessagesSubscribe(listener: () => void): () => void {
  wsMessageListeners.add(listener);
  return () => wsMessageListeners.delete(listener);
}

function getWsMessagesSnapshot(): InboundWsEventWithMeta[] {
  return wsMessages;
}

function addWsMessage(msg: InboundWsEventWithMeta): void {
  wsMessages = cullMessages([...wsMessages, msg]);
  wsMessageListeners.forEach((l) => l());
}

/**
 * Hook for components that need to consume WebSocket messages.
 * Only re-renders when the messages array reference changes.
 */
export function useWsMessages(): InboundWsEventWithMeta[] {
  return useSyncExternalStore(wsMessagesSubscribe, getWsMessagesSnapshot);
}

/** Reset external message store (for tests only). */
export function _resetWsMessages(): void {
  wsMessages = [];
  wsEventSequence = 0;
}

// ===================================================================

// Global WebSocket connection instance
let globalWebSocketConnection: ExtendedWebSocket | null = null;
let wsEventSequence = 0;

type WebSocketDebugEntry =
  | {
      receivedAt: number;
      kind: 'message';
      raw: string;
      parsed: unknown;
    }
  | {
      receivedAt: number;
      kind: 'parse_error';
      raw: string;
      error: string;
    }
  | {
      receivedAt: number;
      kind: 'ws_error';
      url: string;
      readyState: number;
      error: string;
    };

const WS_DEBUG_MAX = 500;
let wsDebugBuffer: WebSocketDebugEntry[] = [];

declare global {
  interface Window {
    __ccuiWsDebugInstalled?: boolean;
    __ccuiWsDump?: () => WebSocketDebugEntry[];
    __ccuiWsClear?: () => void;
    __ccuiWsDownload?: (filename?: string) => void;
  }
}

function isWsDebugEnabled(): boolean {
  try {
    return localStorage.getItem('ccui-ws-debug') === '1';
  } catch {
    return false;
  }
}

function recordWsDebugEntry(entry: WebSocketDebugEntry): void {
  if (!isWsDebugEnabled()) return;
  wsDebugBuffer = [...wsDebugBuffer, entry].slice(-WS_DEBUG_MAX);
}

function installWsDebugGlobals(): void {
  if (typeof window === 'undefined') return;

  if (window.__ccuiWsDebugInstalled) return;
  window.__ccuiWsDebugInstalled = true;

  window.__ccuiWsDump = () => wsDebugBuffer.slice();
  window.__ccuiWsClear = () => {
    wsDebugBuffer = [];
  };
  window.__ccuiWsDownload = (filename = 'ccui-ws-log.json') => {
    const payload = {
      createdAt: new Date().toISOString(),
      url: window.location.href,
      userAgent: navigator.userAgent,
      entries: wsDebugBuffer,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
  };
}

// Maximum number of messages to retain per session
// After this limit, older messages are discarded to prevent unbounded memory growth
const MAX_MESSAGES_PER_SESSION = 500;
// Total maximum messages across all sessions
const MAX_TOTAL_MESSAGES = 2000;

/**
 * Cull messages to prevent unbounded growth
 * Keeps the most recent messages while respecting per-session and total limits
 */
function cullMessages(messages: InboundWsEventWithMeta[]): InboundWsEventWithMeta[] {
  if (!messages || messages.length <= MAX_TOTAL_MESSAGES) {
    return messages;
  }

  // Group messages by session ID
  const messagesBySession = new Map<string, InboundWsEventWithMeta[]>();
  const globalMessages: InboundWsEventWithMeta[] = []; // Messages without session ID

  for (const msg of messages) {
    if (msg.sessionId) {
      if (!messagesBySession.has(msg.sessionId)) {
        messagesBySession.set(msg.sessionId, []);
      }
      messagesBySession.get(msg.sessionId)!.push(msg);
    } else {
      globalMessages.push(msg);
    }
  }

  // Cull each session's messages to MAX_MESSAGES_PER_SESSION
  const culledMessages: InboundWsEventWithMeta[] = [];
  for (const [_sessionId, sessionMessages] of messagesBySession) {
    if (sessionMessages.length > MAX_MESSAGES_PER_SESSION) {
      // Keep only the most recent messages
      culledMessages.push(...sessionMessages.slice(-MAX_MESSAGES_PER_SESSION));
    } else {
      culledMessages.push(...sessionMessages);
    }
  }

  // Add global messages (these are typically few)
  culledMessages.push(...globalMessages);

  // If still too many, apply total limit (keep most recent)
  if (culledMessages.length > MAX_TOTAL_MESSAGES) {
    // Sort by receive time to keep ordering consistent across event variants.
    culledMessages.sort((a, b) => a._receivedAt - b._receivedAt);
    return culledMessages.slice(-MAX_TOTAL_MESSAGES);
  }

  return culledMessages;
}

/**
 * Get or create a global WebSocket connection
 */
export async function getWebSocketConnection(): Promise<ExtendedWebSocket> {
  if (globalWebSocketConnection && globalWebSocketConnection.readyState === WebSocket.OPEN) {
    return globalWebSocketConnection;
  }

  installWsDebugGlobals();

  return new Promise((resolve, reject) => {
    const isPlatform = import.meta.env.VITE_IS_PLATFORM === 'true';

    let wsUrl: string;
    if (isPlatform) {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      wsUrl = `${protocol}//${window.location.host}/ws`;
    } else {
      const token = localStorage.getItem('auth-token');
      if (!token) {
        reject(new Error('No authentication token found'));
        return;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      wsUrl = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
    }

    const ws = new WebSocket(wsUrl) as ExtendedWebSocket;

    ws.onopen = () => {
      globalWebSocketConnection = ws;
      resolve(ws);
    };

    ws.onerror = (error) => {
      reject(error);
    };

    // Add message handler support
    ws.onMessage = (handler: (event: MessageEvent) => void) => {
      ws.addEventListener('message', handler);
      return () => ws.removeEventListener('message', handler);
    };

    // Add send wrapper
    ws.sendMessage = (message: WsCommand) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(message));
      }
    };
  });
}

export function useWebSocket(): UseWebSocketReturn {
  const [ws, setWs] = useState<WebSocket | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const isUnmountingRef = useRef(false);
  const [isConnected, setIsConnected] = useState(false);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const connect = useCallback(async (): Promise<void> => {
    try {
      const isPlatform = import.meta.env.VITE_IS_PLATFORM === 'true';

      // Construct WebSocket URL
      let wsUrl: string;

      if (isPlatform) {
        // Platform mode: Use same domain as the page (goes through proxy)
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        wsUrl = `${protocol}//${window.location.host}/ws`;
      } else {
        // OSS mode: Connect to same host:port that served the page
        const token = localStorage.getItem('auth-token');
        if (!token) {
          // Token not available yet (user not logged in or page still loading)
          // Retry after 1 second - token will be set after login
          reconnectTimeoutRef.current = setTimeout(() => {
            connect();
          }, 1000);
          return;
        }

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        wsUrl = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
      }

      const websocket = new WebSocket(wsUrl);
      wsRef.current = websocket;

      websocket.onopen = () => {
        setIsConnected(true);
        setWs(websocket);
      };

      websocket.onmessage = (event: MessageEvent) => {
        const raw = typeof event.data === 'string' ? event.data : String(event.data);
        try {
          const parsed: unknown = JSON.parse(raw);
          recordWsDebugEntry({
            receivedAt: Date.now(),
            kind: 'message',
            raw,
            parsed,
          });

          const contractResult = safeParseWsEvent(parsed);
          if (!contractResult.success) {
            return;
          }

          wsEventSequence += 1;
          const data: InboundWsEventWithMeta = {
            ...contractResult.data,
            _receivedAt: wsEventSequence,
          };
          addWsMessage(data);
        } catch (error) {
          recordWsDebugEntry({
            receivedAt: Date.now(),
            kind: 'parse_error',
            raw,
            error: error instanceof Error ? error.message : String(error),
          });
          log.error('error parsing WebSocket message', { err: error });
        }
      };

      websocket.onclose = () => {
        wsRef.current = null;
        setIsConnected(false);
        setWs(null);

        // Attempt to reconnect after 3 seconds
        reconnectTimeoutRef.current = setTimeout(() => {
          connect();
        }, 3000);
      };

      websocket.onerror = (error) => {
        // Avoid noisy console errors when the socket is intentionally closed
        // during unmount / fast refresh, or if the browser reports an error for a
        // CONNECTING socket that gets closed before the handshake completes.
        if (
          isUnmountingRef.current ||
          websocket.readyState === WebSocket.CLOSING ||
          websocket.readyState === WebSocket.CLOSED
        ) {
          return;
        }

        recordWsDebugEntry({
          receivedAt: Date.now(),
          kind: 'ws_error',
          url: wsUrl,
          readyState: websocket.readyState,
          error: error instanceof Error ? error.message : String(error),
        });

        if (isWsDebugEnabled()) {
          log.error('WebSocket error', { err: error });
        }
      };
    } catch (error) {
      log.error('error creating WebSocket connection', { err: error });
    }
  }, []);

  useEffect(() => {
    installWsDebugGlobals();
    isUnmountingRef.current = false;
    connect();

    return () => {
      isUnmountingRef.current = true;
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [connect]);

  const sendMessage = (message: WsCommand): void => {
    if (ws && isConnected) {
      ws.send(JSON.stringify(message));
    } else {
      log.warn('WebSocket not connected');
    }
  };

  return {
    ws,
    sendMessage,
    isConnected,
  };
}
