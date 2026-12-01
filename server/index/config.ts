/**
 * Configuration Module
 *
 * Environment loading, constants, and configuration values.
 */

import fs from 'fs';
import net from 'net';
import path, { dirname } from 'path';
import { fileURLToPath } from 'url';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables from .env file
export function loadEnv(): void {
  try {
    const envPath = path.join(__dirname, '../../.env');
    const envFile = fs.readFileSync(envPath, 'utf8');
    envFile.split('\n').forEach((line) => {
      const trimmedLine = line.trim();
      if (trimmedLine && !trimmedLine.startsWith('#')) {
        const [key, ...valueParts] = trimmedLine.split('=');
        if (key && valueParts.length > 0 && !process.env[key]) {
          process.env[key] = valueParts.join('=').trim();
        }
      }
    });
  } catch (e: unknown) {
    log.debug(
      `No .env file found or error reading it: ${e instanceof Error ? e.message : String(e)}`
    );
  }
  log.debug(`PORT from env: ${process.env.PORT}`);
}

// Session status constants
export const SESSION_STATUS = {
  RUNNING: 'running', // Task is actively running
  WAITING_INPUT: 'waiting_input', // Waiting for user input
  COMPLETED: 'completed', // Task completed successfully
  FAILED: 'failed', // Task failed
  IDLE: 'idle', // Session exists but idle
} as const;

export type SessionStatus = (typeof SESSION_STATUS)[keyof typeof SESSION_STATUS];

// Port configuration
export const PORT_RETRY_RANGE = 100;

// AI Master workspace directory - project-level for worktree isolation
// Resolve symlinks at the .claude-code-ui level to match Claude CLI's realpath behavior.
// The ai-master/ subdirectory may not exist yet (created by ensureAIMasterWorkspace),
// but .claude-code-ui/ is created by entrypoint scripts before the server starts.
const _ccuiDataDir = path.join(process.cwd(), '.claude-code-ui');
let _resolvedCcuiDataDir: string;
try {
  _resolvedCcuiDataDir = fs.realpathSync(_ccuiDataDir);
} catch {
  _resolvedCcuiDataDir = _ccuiDataDir;
}
export const AI_MASTER_WORKSPACE = path.join(_resolvedCcuiDataDir, 'ai-master');

// Get the server directory path
export function getServerDir(): string {
  return path.join(__dirname, '..');
}

// Get the project root directory path
export function getProjectRoot(): string {
  return path.join(__dirname, '../..');
}

/**
 * Check if a port is available
 */
export function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once('error', () => resolve(false))
      .once('listening', () => {
        tester.close();
        resolve(true);
      })
      .listen(port, '0.0.0.0');
  });
}

/**
 * Find an available port starting from the given port
 */
export async function findAvailablePort(startPort: number): Promise<number> {
  for (let port = startPort; port < startPort + PORT_RETRY_RANGE; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
    log.warn(`Port ${port} in use, trying ${port + 1}...`);
  }
  throw new Error(`No available port found in range ${startPort}-${startPort + PORT_RETRY_RANGE}`);
}

// Get initial port from environment
export function getInitialPort(): number {
  return parseInt(process.env.PORT || '3001') || 3001;
}

// Get the bind address from environment (defaults to loopback for security).
// Set HOST=0.0.0.0 to expose the server to other machines on the network.
export function getInitialHost(): string {
  return process.env.HOST || '127.0.0.1';
}
