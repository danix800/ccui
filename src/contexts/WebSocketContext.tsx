import React, { createContext, useContext } from 'react';

import { useWebSocket } from '../utils/websocket';

import type { WsEvent } from '@shared/models';
import type { ReactNode } from 'react';

// WebSocket message interface
type WebSocketMessage = WsEvent & { _receivedAt: number };

// WebSocket context value type
interface WebSocketContextType {
  ws: WebSocket | null;
  sendMessage: (message: unknown) => void;
  messages: WebSocketMessage[];
  isConnected: boolean;
}

// WebSocket provider props
interface WebSocketProviderProps {
  children: ReactNode;
}

const WebSocketContext = createContext<WebSocketContextType>({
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

export const WebSocketProvider: React.FC<WebSocketProviderProps> = ({ children }) => {
  const webSocketData = useWebSocket();

  return <WebSocketContext.Provider value={webSocketData}>{children}</WebSocketContext.Provider>;
};

export default WebSocketContext;
