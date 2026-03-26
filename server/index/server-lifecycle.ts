/**
 * Server Lifecycle Module
 *
 * Server startup, shutdown handlers, and lifecycle management.
 */

import fs from 'fs';
import path, { dirname } from 'path';
import { fileURLToPath } from 'url';

import {
  abortClaudeSDKSession,
  closeAllPersistentQueries,
  getAllSessions,
} from '@server/claude-sdk';
import { initializeDatabase } from '@server/database/db';
import { stopAllEditors } from '@server/editor/manager';
import { ensureAIMasterWorkspace, loadAIMasterTemplate } from '@server/index/ai-master';
import { getServerDir } from '@server/index/config';
import { setupProjectsWatcher } from '@server/index/projects-watcher';
import {
  getServer,
  getWss,
  getProjectsWatcher,
  getPtySessionsMap,
} from '@server/index/shared-state';
import indexer from '@server/services/indexer';
import { c } from '@server/utils/logger';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Initialize and start the server
 */
export async function startServer(PORT: number): Promise<void> {
  try {
    const server = getServer();
    if (!server) {
      throw new Error('HTTP server not initialized');
    }

    const serverDir = getServerDir();

    // Initialize authentication database
    await initializeDatabase();

    // Load AI Master template
    await loadAIMasterTemplate();

    // Ensure AI Master workspace exists
    await ensureAIMasterWorkspace(PORT);

    // Check if running in production mode (dist folder exists)
    const distIndexPath = path.join(serverDir, '../dist/index.html');
    const isProduction = fs.existsSync(distIndexPath);

    // Log Claude implementation mode
    console.log(`${c.info('[INFO]')} Using Claude Agents SDK for Claude integration`);
    console.log(
      `${c.info('[INFO]')} Running in ${c.bright(isProduction ? 'PRODUCTION' : 'DEVELOPMENT')} mode`
    );

    if (!isProduction) {
      console.log(
        `${c.warn('[WARN]')} Note: Requests will be proxied to Vite dev server at ${c.dim('http://localhost:' + (process.env.VITE_PORT || 5173))}`
      );
    }

    // Start listening (port was already validated at module load)
    server.listen(PORT, '0.0.0.0', async () => {
      const appInstallPath = path.join(serverDir, '..');

      console.log('');
      console.log(c.dim('═'.repeat(63)));
      console.log(`  ${c.bright('Claude Code UI Server - Ready')}`);
      console.log(c.dim('═'.repeat(63)));
      console.log('');
      // Special marker for dev-manager.js to parse actual port
      console.log(`[SERVER_READY] port=${PORT}`);
      console.log(`${c.info('[INFO]')} Server URL:  ${c.bright('http://0.0.0.0:' + PORT)}`);
      console.log(`${c.info('[INFO]')} Installed at: ${c.dim(appInstallPath)}`);
      console.log(`${c.tip('[TIP]')}  Run "cloudcli status" for full configuration details`);
      console.log('');

      // Start watching the projects folder for changes
      await setupProjectsWatcher();

      // Start the message indexer service
      indexer.start();
    });
  } catch (error) {
    console.error('[ERROR] Failed to start server:', error);
    process.exit(1);
  }
}

/**
 * Perform comprehensive resource cleanup before exit.
 * This prevents orphaned child processes and leaked handles.
 */
async function gracefulCleanup(): Promise<void> {
  // 1. Stop periodic indexer
  indexer.stop();

  // 2. Stop all openvscode-server editor instances
  stopAllEditors();

  // 3. Close persistent browser MCP queries
  await closeAllPersistentQueries();

  // 4. Abort all active Claude SDK sessions (kills child processes)
  const sessionIds = getAllSessions();
  for (const sessionId of sessionIds) {
    try {
      await abortClaudeSDKSession(sessionId);
    } catch (err) {
      console.error(`[WARN] Error aborting session ${sessionId} during shutdown:`, err);
    }
  }

  // 5. Kill PTY sessions and clear timeouts
  const ptySessionsMap = getPtySessionsMap();
  for (const [key, session] of ptySessionsMap) {
    try {
      if (session.timeoutId) clearTimeout(session.timeoutId);
      if (session.pty) session.pty.kill();
    } catch (err) {
      console.error(`[WARN] Error cleaning PTY session ${key}:`, err);
    }
  }
  ptySessionsMap.clear();

  // 6. Close chokidar file watcher
  const watcher = getProjectsWatcher();
  if (watcher) {
    try {
      await watcher.close();
    } catch {
      // non-fatal
    }
  }

  // 7. Close WebSocket server
  const wss = getWss();
  if (wss) {
    wss.close();
  }

  // 8. Close HTTP server
  const server = getServer();
  if (server) {
    server.close();
  }
}

/**
 * Setup graceful shutdown handlers
 */
export function setupShutdownHandlers(): void {
  process.on('SIGINT', async () => {
    console.log('\n[INFO] Received SIGINT, cleaning up...');
    await gracefulCleanup();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    console.log('[INFO] Received SIGTERM, cleaning up...');
    await gracefulCleanup();
    process.exit(0);
  });

  // Catch unhandled promise rejections to prevent process crashes from
  // SDK race conditions (e.g. handleControlRequest writing to a closed transport)
  process.on('unhandledRejection', (reason: unknown) => {
    const message = reason instanceof Error ? reason.message : String(reason);
    if (
      message.includes('ProcessTransport is not ready') ||
      message.includes('Cannot write to terminated process')
    ) {
      console.warn(`${c.warn('[WARN]')} SDK transport race condition (suppressed): ${message}`);
      return;
    }
    console.error(`${c.error('[ERROR]')} Unhandled rejection:`, reason);
  });
}
