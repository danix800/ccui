import { createContext, useContext } from 'react';

import type { InboundWsEventWithMeta } from '../utils/websocket';
import type { WsCommand } from '@shared/models';

interface WebSocketContextType {
  ws: WebSocket | null;
  sendMessage: (message: WsCommand) => void;
  messages: InboundWsEventWithMeta[];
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
