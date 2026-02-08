/**
 * WebSocket Handler Module
 *
 * Main entry point for WebSocket server setup and connection handlers.
 * This module re-exports functionality from specialized sub-modules:
 * - ws-connection-manager.js: Connection lifecycle, utilities, and server creation
 * - ws-chat-handler.js: Chat WebSocket handling for Claude/Cursor/Codex
 * - ws-shell-handler.js: Shell/terminal WebSocket handling
 */

import { Server as HttpServer } from 'http';
import { WebSocketServer } from 'ws';

// Re-export connection management utilities
export {
    detectSessionStatus,
    getActiveSessions,
    broadcastSessionStatus,
    WebSocketWriter,
    createWebSocketServer as createWebSocketServerBase
} from './ws-connection-manager.js';

// Re-export chat handler
export { handleChatConnection } from './ws-chat-handler.js';

// Re-export shell handler
export { handleShellConnection } from './ws-shell-handler.js';

// Import handlers for the main createWebSocketServer function
import { createWebSocketServer as createWebSocketServerBase } from './ws-connection-manager.js';
import { handleChatConnection } from './ws-chat-handler.js';
import { handleShellConnection } from './ws-shell-handler.js';

/**
 * Create and configure the WebSocket server with all handlers
 * @param server - The HTTP server to attach to
 * @returns The configured WebSocket server
 */
export function createWebSocketServer(server: HttpServer): WebSocketServer {
    return createWebSocketServerBase(server, handleChatConnection, handleShellConnection);
}