#!/usr/bin/env node

/**
 * Development Server Manager
 *
 * Manages dev server lifecycle with automatic port allocation
 * and state tracking for worktree parallel development.
 *
 * Usage:
 *   node scripts/dev-manager.js start   - Start dev server
 *   node scripts/dev-manager.js stop    - Stop dev server
 *   node scripts/dev-manager.js status  - Show server status
 */

import { spawn } from 'child_process';
import fs from 'fs/promises';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const STATE_FILE = path.join(PROJECT_ROOT, '.dev-server.json');

// Port ranges
const SERVER_PORT_START = 3000;
const CLIENT_PORT_START = 5173;
const PORT_RANGE = 100;

/**
 * Check if a port is available
 */
async function isPortAvailable(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close();
      resolve(true);
    });
    server.listen(port, '127.0.0.1');
  });
}

/**
 * Find an available port starting from the given port
 */
async function findAvailablePort(startPort) {
  for (let port = startPort; port < startPort + PORT_RANGE; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found in range ${startPort}-${startPort + PORT_RANGE}`);
}

/**
 * Check if a process is running by PID
 */
function isProcessRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Read current state file
 */
async function readState() {
  try {
    const content = await fs.readFile(STATE_FILE, 'utf8');
    return JSON.parse(content);
  } catch {
    return null;
  }
}

/**
 * Write state file
 */
async function writeState(state) {
  await fs.writeFile(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
}

/**
 * Delete state file
 */
async function deleteState() {
  try {
    await fs.unlink(STATE_FILE);
  } catch {
    // Ignore if file doesn't exist
  }
}

/**
 * Get worktree name from git
 */
async function getWorktreeName() {
  try {
    const gitDir = path.join(PROJECT_ROOT, '.git');
    const stat = await fs.stat(gitDir);

    if (stat.isFile()) {
      // This is a worktree, .git is a file pointing to the main repo
      const content = await fs.readFile(gitDir, 'utf8');
      const match = content.match(/gitdir: (.+)/);
      if (match) {
        // Extract worktree name from path like .git/worktrees/feature-auth
        const parts = match[1].split('/');
        const worktreesIndex = parts.indexOf('worktrees');
        if (worktreesIndex !== -1 && parts[worktreesIndex + 1]) {
          return parts[worktreesIndex + 1];
        }
      }
    }

    // Main repo, use 'main' as name
    return 'main';
  } catch {
    return 'unknown';
  }
}

/**
 * Generate a short unique ID
 */
function generateId() {
  return Math.random().toString(36).substring(2, 10);
}

/**
 * Start the development server
 */
async function start() {
  console.log('Starting development server...\n');

  // Check if already running
  const existingState = await readState();
  if (existingState) {
    const serverRunning = existingState.server?.pid && isProcessRunning(existingState.server.pid);
    const clientRunning = existingState.client?.pid && isProcessRunning(existingState.client.pid);

    if (serverRunning || clientRunning) {
      console.error('Error: Development server is already running!');
      console.error(`  Server: port ${existingState.server?.port}, PID ${existingState.server?.pid}`);
      console.error(`  Client: port ${existingState.client?.port}, PID ${existingState.client?.pid}`);
      console.error('\nUse "npm run dev:stop" to stop the existing server first.');
      process.exit(1);
    }

    // Stale state file, clean it up
    console.log('Cleaning up stale state file...');
    await deleteState();
  }

  // Find available ports
  const serverPort = await findAvailablePort(SERVER_PORT_START);
  const clientPort = await findAvailablePort(CLIENT_PORT_START);
  const worktreeName = await getWorktreeName();
  const worktreeId = generateId();

  console.log(`Worktree: ${worktreeName}`);
  console.log(`Server port: ${serverPort}`);
  console.log(`Client port: ${clientPort}\n`);

  // Prepare environment
  const env = {
    ...process.env,
    PORT: String(serverPort),
    VITE_PORT: String(clientPort),
    WORKTREE_NAME: worktreeName,
    WORKTREE_ID: worktreeId
  };

  // Start concurrently
  const child = spawn('npx', [
    'concurrently',
    '--kill-others',
    '--names', 'server,client',
    '--prefix-colors', 'blue,green',
    `node server/index.js`,
    `npx vite --host --port ${clientPort}`
  ], {
    cwd: PROJECT_ROOT,
    env,
    stdio: 'inherit',
    shell: true
  });

  // Write state file
  const state = {
    server: {
      pid: child.pid,
      port: serverPort,
      startedAt: new Date().toISOString(),
      worktree: worktreeName,
      command: 'npm run dev'
    },
    client: {
      pid: child.pid, // Same parent process
      port: clientPort,
      startedAt: new Date().toISOString()
    },
    env: {
      WORKTREE_NAME: worktreeName,
      WORKTREE_ID: worktreeId
    }
  };

  await writeState(state);
  console.log(`State saved to ${STATE_FILE}\n`);

  // Handle exit
  const cleanup = async () => {
    console.log('\nShutting down...');
    await deleteState();
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  child.on('exit', async (code) => {
    await deleteState();
    process.exit(code || 0);
  });
}

/**
 * Stop the development server
 */
async function stop() {
  const state = await readState();

  if (!state) {
    console.log('No running development server found.');
    return;
  }

  console.log('Stopping development server...');

  const pid = state.server?.pid;
  if (pid && isProcessRunning(pid)) {
    try {
      // Kill the process group
      process.kill(-pid, 'SIGTERM');
      console.log(`Sent SIGTERM to process group ${pid}`);
    } catch {
      try {
        // Fallback to killing just the process
        process.kill(pid, 'SIGTERM');
        console.log(`Sent SIGTERM to process ${pid}`);
      } catch (e) {
        console.error(`Failed to stop process ${pid}:`, e.message);
      }
    }
  } else {
    console.log('Process not running (stale state file).');
  }

  await deleteState();
  console.log('State file cleaned up.');
  console.log('Done.');
}

/**
 * Show server status
 */
async function status() {
  const state = await readState();

  if (!state) {
    console.log('Status: Not running');
    console.log('\nNo .dev-server.json found.');
    return;
  }

  const serverRunning = state.server?.pid && isProcessRunning(state.server.pid);
  const clientRunning = state.client?.pid && isProcessRunning(state.client.pid);

  console.log(`Status: ${serverRunning || clientRunning ? 'Running' : 'Stopped (stale state)'}`);
  console.log('');
  console.log('Server:');
  console.log(`  Port: ${state.server?.port}`);
  console.log(`  PID: ${state.server?.pid} (${serverRunning ? 'running' : 'not running'})`);
  console.log(`  Started: ${state.server?.startedAt}`);
  console.log(`  Worktree: ${state.server?.worktree}`);
  console.log('');
  console.log('Client:');
  console.log(`  Port: ${state.client?.port}`);
  console.log(`  PID: ${state.client?.pid} (${clientRunning ? 'running' : 'not running'})`);
  console.log('');
  console.log('Environment:');
  console.log(`  WORKTREE_NAME: ${state.env?.WORKTREE_NAME}`);
  console.log(`  WORKTREE_ID: ${state.env?.WORKTREE_ID}`);

  if (!serverRunning && !clientRunning) {
    console.log('\nNote: State file exists but processes are not running.');
    console.log('Run "npm run dev:stop" to clean up, or "npm run dev:start" to start fresh.');
  }
}

// Main
const command = process.argv[2];

switch (command) {
  case 'start':
    start();
    break;
  case 'stop':
    stop();
    break;
  case 'status':
    status();
    break;
  default:
    console.log('Usage: node scripts/dev-manager.js <command>');
    console.log('');
    console.log('Commands:');
    console.log('  start   Start the development server');
    console.log('  stop    Stop the development server');
    console.log('  status  Show server status');
    process.exit(1);
}
