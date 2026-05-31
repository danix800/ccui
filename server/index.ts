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

import { archiveDb } from '@server/database/archive';
import { DB_PATH } from '@server/database/connection';
import { userDb } from '@server/database/users';
import { HarnessWatchdog } from '@server/harness/watchdog';
import {
  ensureAIMasterWorkspace,
  removePermissionHook,
  setupPermissionHook,
} from '@server/index/ai-master';
import { mountCatchAllRoute, mountRoutes } from '@server/index/api-routes';
import {
  AI_MASTER_WORKSPACE,
  SESSION_STATUS,
  findAvailablePort,
  getInitialPort,
  loadEnv,
} from '@server/index/config';
import { mountFileOperationRoutes } from '@server/index/file-operations';
import { getFileTree, permToRwx } from '@server/index/file-tree';
import { createExpressApp, setupStaticFiles } from '@server/index/middleware';
import {
  broadcastProgress,
  generateLoadId,
  setupProjectsWatcher,
} from '@server/index/projects-watcher';
import { setupShutdownHandlers, startServer } from '@server/index/server-lifecycle';
import {
  getApp,
  getPtySessionsMap,
  getServer,
  getWss,
  setHarnessWatchdog,
} from '@server/index/shared-state';
import {
  WebSocketWriter,
  broadcastSessionStatus,
  createWebSocketServer,
  detectSessionStatus,
} from '@server/index/websocket-handler';
import { startStream } from '@server/notifications/stream-client';
import { setupEditorWebSocketProxy } from '@server/routes/editor';
import { startArchiveCleanup } from '@server/services/archive-cleanup';
import { startIpMonitor } from '@server/services/ip-monitor';
import { initSessionOrchestrator } from '@server/services/session-orchestrator';
import { buildGlobalBroadcaster } from '@server/services/session-orchestrator-broadcaster';
import { createLogger } from '@server/utils/logger';

import type { Express } from 'express';
import type { Server } from 'http';
import type { WebSocketServer } from 'ws';

const log = createLogger(import.meta.url);

// Load environment variables first
loadEnv();

// Find available port (top-level await)
const initialPort: number = getInitialPort();
const PORT: number = await findAvailablePort(initialPort);

// Expose actual port so mcp-config.ts (and any in-process code) can discover
// the backend URL without reading dev-server.json or guessing.
process.env.CLAUDE_CODE_UI_URL = `http://localhost:${PORT}`;

if (PORT !== initialPort) {
  log.info(`Using port ${PORT} (initial port ${initialPort} was unavailable)`);
}

// Create Express app and HTTP server
const { app, server }: { app: Express; server: Server } = createExpressApp();

// Create WebSocket server
const wss: WebSocketServer = createWebSocketServer(server);

// Make WebSocket server available to routes
app.locals.wss = wss;

// Session orchestrator singleton — initialized AFTER wss exists, BEFORE
// mountRoutes so the routes can call getSessionOrchestrator() safely.
initSessionOrchestrator(
  { ptySessionsMap: getPtySessionsMap(), AI_MASTER_WORKSPACE },
  buildGlobalBroadcaster(wss)
);

// Setup editor WebSocket proxy — must be after server creation and after
// createWebSocketServer (which skips /api/editor/proxy paths via early return)
setupEditorWebSocketProxy();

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

// Start archive cleanup scheduler and backfill any null titles
startArchiveCleanup();
startIpMonitor(PORT);

// Start harness session watchdog (role-specific timeouts via env vars)
const harnessWatchdog = new HarnessWatchdog();
harnessWatchdog.start();
setHarnessWatchdog(harnessWatchdog);

// Start code intelligence service in the background (non-blocking)
{
  const { CIProxy } = await import('@server/code-intelligence/ci-proxy');
  const { setCodeIntelligenceService } = await import('@server/code-intelligence/index');
  const ciProxy = new CIProxy(DB_PATH);
  setCodeIntelligenceService(ciProxy);
  ciProxy
    .init()
    .then(() => {
      log.info('Code intelligence service ready');
    })
    .catch((err) => {
      log.error('Code intelligence service failed to initialize', { err });
    });
}

// Start DingTalk Stream if configured
{
  const streamConfig = userDb.getFirstDingTalkStreamConfig();
  if (
    streamConfig?.dingtalk_app_key &&
    streamConfig?.dingtalk_app_secret &&
    streamConfig?.dingtalk_stream_enabled
  ) {
    startStream({
      appKey: streamConfig.dingtalk_app_key,
      appSecret: streamConfig.dingtalk_app_secret,
      cardTemplateId: streamConfig.dingtalk_card_template_id || undefined,
      conversationId: streamConfig.dingtalk_conversation_id || undefined,
      userId: streamConfig.id,
    });
  }
}

const backfilled = archiveDb.backfillTitles();
if (backfilled > 0) {
  log.info(`[Archive] Backfilled titles for ${backfilled} archived session(s)`);
}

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
  generateLoadId,
};
