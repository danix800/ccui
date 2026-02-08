/**
 * Configuration Module
 *
 * Environment loading, constants, and configuration values.
 */

import fs from 'fs';
import path from 'path';
import net from 'net';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { c } from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables from .env file
export function loadEnv(): void {
    try {
        const envPath = path.join(__dirname, '../../.env');
        const envFile = fs.readFileSync(envPath, 'utf8');
        envFile.split('\n').forEach(line => {
            const trimmedLine = line.trim();
            if (trimmedLine && !trimmedLine.startsWith('#')) {
                const [key, ...valueParts] = trimmedLine.split('=');
                if (key && valueParts.length > 0 && !process.env[key]) {
                    process.env[key] = valueParts.join('=').trim();
                }
            }
        });
    } catch (e: any) {
        console.log('No .env file found or error reading it:', e.message);
    }
    console.log('PORT from env:', process.env.PORT);
}

// Special prefix marker for AI Master messages
// This marker is used by the frontend to distinguish AI Master messages from user messages
// Format: [AI Master] at the start of the message - this is visible but clearly indicates the source
export const AI_MASTER_MESSAGE_MARKER = '[AI Master] ';

// Session status constants
export const SESSION_STATUS = {
    RUNNING: 'running',      // Task is actively running
    WAITING_INPUT: 'waiting_input',  // Waiting for user input
    COMPLETED: 'completed',  // Task completed successfully
    FAILED: 'failed',        // Task failed
    IDLE: 'idle'             // Session exists but idle
} as const;

export type SessionStatus = typeof SESSION_STATUS[keyof typeof SESSION_STATUS];

// Port configuration
export const PORT_RETRY_RANGE = 100;

// AI Master workspace directory - project-level for worktree isolation
// Uses process.cwd() to support multiple worktrees with independent AI Master configs
export const AI_MASTER_WORKSPACE = path.join(process.cwd(), '.claude-code-ui', 'ai-master');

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
        const tester = net.createServer()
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
        console.log(`${c.warn('[WARN]')} Port ${port} in use, trying ${port + 1}...`);
    }
    throw new Error(`No available port found in range ${startPort}-${startPort + PORT_RETRY_RANGE}`);
}

// Get initial port from environment
export function getInitialPort(): number {
    return parseInt(process.env.PORT || '3001') || 3001;
}