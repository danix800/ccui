/**
 * Server Lifecycle Module
 *
 * Server startup, shutdown handlers, and lifecycle management.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { initializeDatabase } from '../database/db.js';
import { closeAllPersistentQueries } from '../claude-sdk.js';
import indexer from '../services/indexer.js';
import { c } from '../utils/logger.js';
import { getServerDir } from './config.js';
import { getServer } from './shared-state.js';
import { setupProjectsWatcher } from './projects-watcher.js';
import { ensureAIMasterWorkspace, loadAIMasterTemplate } from './ai-master.js';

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
        console.log(`${c.info('[INFO]')} Running in ${c.bright(isProduction ? 'PRODUCTION' : 'DEVELOPMENT')} mode`);

        if (!isProduction) {
            console.log(`${c.warn('[WARN]')} Note: Requests will be proxied to Vite dev server at ${c.dim('http://localhost:' + (process.env.VITE_PORT || 5173))}`);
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
 * Setup graceful shutdown handlers
 */
export function setupShutdownHandlers(): void {
    // Graceful shutdown handlers for cleaning up persistent browser MCP connections
    process.on('SIGINT', async () => {
        console.log('\n[INFO] Received SIGINT, cleaning up...');
        indexer.stop();
        await closeAllPersistentQueries();
        process.exit(0);
    });

    process.on('SIGTERM', async () => {
        console.log('[INFO] Received SIGTERM, cleaning up...');
        indexer.stop();
        await closeAllPersistentQueries();
        process.exit(0);
    });
}