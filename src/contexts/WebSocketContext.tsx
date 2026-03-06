import React from 'react';

import { WebSocketContext } from '@/contexts/useWebSocketContext';
import { useWebSocket } from '@/utils/websocket';

import type { ReactNode } from 'react';

// WebSocket provider props
interface WebSocketProviderProps {
  children: ReactNode;
}

export const WebSocketProvider: React.FC<WebSocketProviderProps> = ({ children }) => {
  const webSocketData = useWebSocket();

  return <WebSocketContext.Provider value={webSocketData}>{children}</WebSocketContext.Provider>;
};
