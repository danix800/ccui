import { createContext, useContext } from 'react';

import type { WsCommand } from '@shared/models';

interface WebSocketContextType {
  ws: WebSocket | null;
  sendMessage: (message: WsCommand) => void;
  isConnected: boolean;
}

export const WebSocketContext = createContext<WebSocketContextType>({
  ws: null,
  sendMessage: () => {},
  isConnected: false,
});

export const useWebSocketContext = (): WebSocketContextType => {
  const context = useContext(WebSocketContext);
  if (!context) {
    throw new Error('useWebSocketContext must be used within a WebSocketProvider');
  }
  return context;
};
