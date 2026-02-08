#!/usr/bin/env node
/**
 * Server Entry Point
 *
 * This is the main entry point for the Claude Code UI server.
 * It initializes all modules and starts the server.
 *
 * The actual implementation is split into focused modules in ./index/ directory:
 * - config.js: Environment loading, constants
 * - shared-state.js: Shared state management
 * - middleware.js: Express app setup
 * - api-routes.js: Route mounting
 * - websocket-handler.js: WebSocket connections
 * - file-operations.js: File upload endpoints
 * - ai-master.js: AI Master workspace
 * - file-tree.js: File tree utilities
 * - projects-watcher.js: Projects folder watcher
 * - server-lifecycle.js: Server startup/shutdown
 */

// Import type definitions
import type { Express } from 'express';
import type { Server } from 'http';
import type { WebSocketServer } from 'ws';

// Load environment variables first
import { loadEnv, findAvailablePort, getInitialPort, SESSION_STATUS, AI_MASTER_WORKSPACE } from './index/config.js';
loadEnv();

// Import shared state
import { setWss, getWss, getApp, getServer, getPtySessionsMap } from './index/shared-state.js';

// Import middleware
import { createExpressApp, setupStaticFiles } from './index/middleware.js';

// Import WebSocket handler
import { createWebSocketServer, WebSocketWriter, detectSessionStatus, broadcastSessionStatus } from './index/websocket-handler.js';

// Import routes
import { mountRoutes, mountCatchAllRoute } from './index/api-routes.js';

// Import file operations
import { mountFileOperationRoutes } from './index/file-operations.js';

// Import server lifecycle
import { startServer, setupShutdownHandlers } from './index/server-lifecycle.js';

// Import AI Master utilities
import { ensureAIMasterWorkspace, setupPermissionHook, removePermissionHook } from './index/ai-master.js';

// Import file tree utilities
import { getFileTree, permToRwx } from './index/file-tree.js';

// Import projects watcher utilities
import { setupProjectsWatcher, broadcastProgress, generateLoadId } from './index/projects-watcher.js';

// Find available port (top-level await)
const initialPort: number = getInitialPort();
const PORT: number = await findAvailablePort(initialPort);

if (PORT !== initialPort) {
    const { c } = await import('./utils/logger.js');
    console.log(`${c.info('[INFO]')} Using port ${PORT} (initial port ${initialPort} was unavailable)`);
}

// Create Express app and HTTP server
const { app, server }: { app: Express; server: Server } = createExpressApp();

// Create WebSocket server
const wss: WebSocketServer = createWebSocketServer(server);

// Make WebSocket server available to routes
app.locals.wss = wss;

// Setup static files
setupStaticFiles(app);

// Mount API routes
mountRoutes(app, PORT);

// Mount file operation routes (transcription, image upload, token usage)
mountFileOperationRoutes(app);

// Mount catch-all route LAST to avoid blocking API routes
mountCatchAllRoute(app);

// Setup shutdown handlers
setupShutdownHandlers();

// Start the server
startServer(PORT);

// Re-export for backward compatibility and testing
export {
    // Config
    SESSION_STATUS,
    AI_MASTER_WORKSPACE,
    PORT,

    // Shared state
    getWss,
    getApp,
    getServer,
    getPtySessionsMap,

    // WebSocket
    WebSocketWriter,
    detectSessionStatus,
    broadcastSessionStatus,

    // AI Master
    ensureAIMasterWorkspace,
    setupPermissionHook,
    removePermissionHook,

    // File tree
    getFileTree,
    permToRwx,

    // Projects watcher
    setupProjectsWatcher,
    broadcastProgress,
    generateLoadId
};
