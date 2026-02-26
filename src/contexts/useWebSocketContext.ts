import { createContext, useContext } from 'react';

import type { WsEvent } from '@shared/models';

type WebSocketMessage = WsEvent & { _receivedAt: number };

interface WebSocketContextType {
  ws: WebSocket | null;
  sendMessage: (message: unknown) => void;
  messages: WebSocketMessage[];
  isConnected: boolean;
}

export const WebSocketContext = createContext<WebSocketContextType>({
  ws: null,
  sendMessage: () => {},
  messages: [],
  isConnected: false,
});

export const useWebSocketContext = (): WebSocketContextType => {
  const context = useContext(WebSocketContext);
  if (!context) {
    throw new Error('useWebSocketContext must be used within a WebSocketProvider');
  }
  return context;
};
