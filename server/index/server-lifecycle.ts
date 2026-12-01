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
import { getCodeIntelligenceService } from '@server/code-intelligence/index';
import { initializeDatabase } from '@server/database/db';
import { stopAllEditors } from '@server/editor/manager';
import { ensureAIMasterWorkspace, loadAIMasterTemplate } from '@server/index/ai-master';
import { getInitialHost, getServerDir } from '@server/index/config';
import { setupProjectsWatcher } from '@server/index/projects-watcher';
import {
  getServer,
  getWss,
  getProjectsWatcher,
  getPtySessionsMap,
  getHarnessWatchdog,
} from '@server/index/shared-state';
import { stopStream } from '@server/notifications/stream-client';
import {
  createBackup,
  startBackupService,
  stopBackupService,
} from '@server/services/backup-service';
import { pruneOrphanedData } from '@server/services/cleanup-service';
import { startConductor, stopConductor } from '@server/services/conductor';
import { startEventCleanup, stopEventCleanup } from '@server/services/event-bus/cleanup';
import { startHubAgent, stopHubAgent } from '@server/services/hub-agent';
import indexer from '@server/services/indexer';
import knowledgeLifecycle from '@server/services/knowledge-lifecycle';
import projectService from '@server/services/project-service';
import scheduler from '@server/services/scheduler';
import { startStuckSignals, stopStuckSignals } from '@server/services/stuck-signals';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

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
    await initializeDatabase(async () => {
      await createBackup('pre-migration');
    });

    // Prune orphaned data from previous session/project deletions
    pruneOrphanedData();

    // Load AI Master template
    await loadAIMasterTemplate();

    // Ensure AI Master workspace exists
    await ensureAIMasterWorkspace(PORT);

    // Check if running in production mode (dist folder exists)
    const distIndexPath = path.join(serverDir, '../dist/index.html');
    const isProduction = fs.existsSync(distIndexPath);

    // Log Claude implementation mode
    log.info('Using Claude Agents SDK for Claude integration');
    log.info(`Running in ${isProduction ? 'PRODUCTION' : 'DEVELOPMENT'} mode`);

    if (!isProduction) {
      log.warn(
        `Note: Requests will be proxied to Vite dev server at http://localhost:${process.env.VITE_PORT || 5173}`
      );
    }

    // Start listening (port was already validated at module load)
    const HOST = getInitialHost();
    server.listen(PORT, HOST, async () => {
      const appInstallPath = path.join(serverDir, '..');

      log.info('═'.repeat(63));
      log.info('Claude Code UI Server - Ready');
      log.info('═'.repeat(63));
      // Special marker for dev-manager.js to parse actual port
      log.info(`[SERVER_READY] port=${PORT}`);
      log.info(`Server URL:  http://${HOST}:${PORT}`);
      log.info(`Installed at: ${appInstallPath}`);
      log.info('Run "cloudcli status" for full configuration details');

      // Start watching the projects folder for changes
      await setupProjectsWatcher();

      // Start the message indexer service
      indexer.start();

      // Start knowledge lifecycle service (periodic cleanup)
      knowledgeLifecycle.start();

      // Start database backup service
      startBackupService();

      // Start scheduler service
      scheduler.start(PORT);

      // Start S3 event-bus retention cleanup (24h interval, 90-day retention)
      startEventCleanup();

      // Start S4 stuck-signals detector (subscribe + 1min tick)
      startStuckSignals();

      // Start S5 conductor (passive triage subscriber; no-op when disabled)
      startConductor();

      // Start S5b Conductor Hub agent (active prioritization workbench;
      // no-op when disabled). Runs after S5 so cold-start can already see
      // any triage rows that boot-time S5 produced.
      startHubAgent();

      // Warm up project cache in background so first user request hits hot cache
      projectService.listProjects().catch((err) => {
        log.warn('Project cache warmup failed (non-fatal):', { err });
      });
    });
  } catch (error) {
    log.error('Failed to start server:', { err: error });
    process.exit(1);
  }
}

/**
 * Perform comprehensive resource cleanup before exit.
 * This prevents orphaned child processes and leaked handles.
 */
async function gracefulCleanup(): Promise<void> {
  // 1. Stop DingTalk Stream WebSocket connection
  stopStream();

  // 1.5. Stop scheduler service
  scheduler.stop();

  // 1.6. Stop S3 event-bus retention cleanup interval
  stopEventCleanup();

  // 1.7. Stop S4 stuck-signals detector
  stopStuckSignals();

  // 1.75. Stop S5b conductor hub (idempotent; awaits in-flight LLM calls
  // up to grace). Must drain before S5 stops so any in-flight Hub
  // requests can still write through the underlying conductor surface.
  await stopHubAgent();

  // 1.8. Stop S5 conductor (idempotent; awaits in-flight SDK calls up to grace)
  await stopConductor();

  // 2. Stop periodic indexer
  indexer.stop();

  // 2.5. Stop knowledge lifecycle service
  knowledgeLifecycle.stop();

  // 2.6. Stop database backup service
  stopBackupService();

  // 2.7. Stop harness session watchdog
  const watchdog = getHarnessWatchdog();
  if (watchdog) {
    watchdog.stop();
  }

  // 3. Stop all openvscode-server editor instances
  stopAllEditors();

  // 4. Close persistent browser MCP queries
  await closeAllPersistentQueries();

  // 5. Abort all active Claude SDK sessions (kills child processes)
  const sessionIds = getAllSessions();
  for (const sessionId of sessionIds) {
    try {
      await abortClaudeSDKSession(sessionId);
    } catch (err) {
      log.warn(`Error aborting session ${sessionId} during shutdown:`, { err });
    }
  }

  // 6. Kill PTY sessions and clear timeouts
  const ptySessionsMap = getPtySessionsMap();
  for (const [key, session] of ptySessionsMap) {
    try {
      if (session.timeoutId) clearTimeout(session.timeoutId);
      if (session.pty) session.pty.kill();
    } catch (err) {
      log.warn(`Error cleaning PTY session ${key}:`, { err });
    }
  }
  ptySessionsMap.clear();

  // 7. Shut down code-intelligence service (watchers, parsers, DB)
  try {
    const ciService = getCodeIntelligenceService();
    if (ciService) {
      await ciService.shutdown();
      log.info('Code-intelligence service shut down');
    }
  } catch (err) {
    log.warn('Error shutting down code-intelligence service:', { err });
  }

  // 8. Close projects-watcher
  const watcher = getProjectsWatcher();
  if (watcher) {
    try {
      await watcher.close();
    } catch {
      // non-fatal
    }
  }

  // 9. Close WebSocket server
  const wss = getWss();
  if (wss) {
    wss.close();
  }

  // 10. Close HTTP server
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
    log.info('Received SIGINT, cleaning up...');
    await gracefulCleanup();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    log.info('Received SIGTERM, cleaning up...');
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
      log.warn(`SDK transport race condition (suppressed): ${message}`);
      return;
    }
    log.error('Unhandled rejection:', { err: reason });
  });
}
