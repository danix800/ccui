/**
 * WebSocket Handler Module
 *
 * Main entry point for WebSocket server setup and connection handlers.
 * This module re-exports functionality from specialized sub-modules:
 * - ws-connection-manager.js: Connection lifecycle, utilities, and server creation
 * - ws-chat-handler.js: Chat WebSocket handling for Claude/Cursor/Codex
 * - ws-shell-handler.js: Shell/terminal WebSocket handling
 */

// Re-export connection management utilities
export {
  detectSessionStatus,
  getActiveSessions,
  broadcastSessionStatus,
  WebSocketWriter,
  createWebSocketServer as createWebSocketServerBase,
} from '@server/index/ws-connection-manager';

// Re-export chat handler
export { handleChatConnection } from '@server/index/ws-chat-handler';

// Re-export shell handler
export { handleShellConnection } from '@server/index/ws-shell-handler';

// Import handlers for the main createWebSocketServer function
import { handleAsrStreamConnection } from '@server/index/asr-stream';
import { handleChatConnection } from '@server/index/ws-chat-handler';
import { createWebSocketServer as createWebSocketServerBase } from '@server/index/ws-connection-manager';
import { handleShellConnection } from '@server/index/ws-shell-handler';

import type { Server as HttpServer } from 'http';
import type { WebSocketServer } from 'ws';

/**
 * Create and configure the WebSocket server with all handlers
 * @param server - The HTTP server to attach to
 * @returns The configured WebSocket server
 */
export function createWebSocketServer(server: HttpServer): WebSocketServer {
  return createWebSocketServerBase(
    server,
    handleChatConnection,
    handleShellConnection,
    handleAsrStreamConnection
  );
}
