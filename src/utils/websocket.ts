import { useState, useEffect, useRef } from 'react';

// Types
export interface WebSocketMessage {
  sessionId?: string;
  _receivedAt?: number;
  timestamp?: number;
  [key: string]: any;
}

export interface ExtendedWebSocket extends WebSocket {
  onMessage?: (handler: (event: MessageEvent) => void) => () => void;
  sendMessage?: (message: any) => void;
}

export interface UseWebSocketReturn {
  ws: WebSocket | null;
  sendMessage: (message: any) => void;
  messages: WebSocketMessage[];
  isConnected: boolean;
}

// Global WebSocket connection instance
let globalWebSocketConnection: ExtendedWebSocket | null = null;

// Maximum number of messages to retain per session
// After this limit, older messages are discarded to prevent unbounded memory growth
const MAX_MESSAGES_PER_SESSION = 500;
// Total maximum messages across all sessions
const MAX_TOTAL_MESSAGES = 2000;

/**
 * Cull messages to prevent unbounded growth
 * Keeps the most recent messages while respecting per-session and total limits
 */
function cullMessages(messages: WebSocketMessage[]): WebSocketMessage[] {
  if (!messages || messages.length <= MAX_TOTAL_MESSAGES) {
    return messages;
  }

  // Group messages by session ID
  const messagesBySession = new Map<string, WebSocketMessage[]>();
  const globalMessages: WebSocketMessage[] = []; // Messages without session ID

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
  const culledMessages: WebSocketMessage[] = [];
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
    // Sort by timestamp if available, otherwise by array order
    culledMessages.sort((a, b) => {
      const timeA = a._receivedAt || a.timestamp || 0;
      const timeB = b._receivedAt || b.timestamp || 0;
      return timeA - timeB;
    });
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
    ws.sendMessage = (message: any) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(message));
      }
    };
  });
}

export function useWebSocket(): UseWebSocketReturn {
  const [ws, setWs] = useState<WebSocket | null>(null);
  const [messages, setMessages] = useState<WebSocketMessage[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    connect();

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (ws) {
        ws.close();
      }
    };
  }, []); // Keep dependency array but add proper cleanup

  const connect = async (): Promise<void> => {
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

      websocket.onopen = () => {
        setIsConnected(true);
        setWs(websocket);
      };

      websocket.onmessage = (event: MessageEvent) => {
        try {
          const data = JSON.parse(event.data) as WebSocketMessage;
          // Add timestamp to the message for proper ordering during culling
          data._receivedAt = Date.now();
          setMessages((prev) => {
            const newMessages = [...prev, data];
            // Apply message culling to prevent unbounded memory growth
            return cullMessages(newMessages);
          });
        } catch (error) {
          console.error('Error parsing WebSocket message:', error);
        }
      };

      websocket.onclose = () => {
        setIsConnected(false);
        setWs(null);

        // Attempt to reconnect after 3 seconds
        reconnectTimeoutRef.current = setTimeout(() => {
          connect();
        }, 3000);
      };

      websocket.onerror = (error) => {
        console.error('WebSocket error:', error);
      };
    } catch (error) {
      console.error('Error creating WebSocket connection:', error);
    }
  };

  const sendMessage = (message: any): void => {
    if (ws && isConnected) {
      ws.send(JSON.stringify(message));
    } else {
      console.warn('WebSocket not connected');
    }
  };

  return {
    ws,
    sendMessage,
    messages,
    isConnected,
  };
}
