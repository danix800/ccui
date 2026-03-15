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

import { spawn, execSync } from 'child_process';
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
 * Check if a port is available (any binding)
 */
async function isPortAvailable(port) {
  return new Promise((resolve) => {
    // Use lsof to check if ANY process is listening on this port
    try {
      const result = execSync(`lsof -ti:${port}`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
      // If lsof returns any PIDs, the port is in use
      resolve(!result);
    } catch {
      // lsof returns error (exit code 1) if no process found - port is available
      resolve(true);
    }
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
      console.error(`  Server: PID ${existingState.server?.pid}, port ${existingState.server?.port}, http://localhost:${existingState.server?.port}`);
      console.error(`  Client: PID ${existingState.client?.pid}, port ${existingState.client?.port}, http://localhost:${existingState.client?.port}`);
      console.error('\nUse "npm run dev:stop" to stop the existing server first.');
      process.exit(1);
    }

    // Stale state file, clean it up
    console.log('Cleaning up stale state file...');
    await deleteState();
  }

  const worktreeName = await getWorktreeName();
  const worktreeId = generateId();
  const initialServerPort = await findAvailablePort(SERVER_PORT_START);

  console.log(`Worktree: ${worktreeName}`);
  console.log(`Starting server...\n`);

  // Prepare environment for server
  // Include --expose-gc so the /api/debug/memory/gc endpoint can trigger GC
  const existingNodeOptions = process.env.NODE_OPTIONS || '';
  const exposeGcFlag = '--expose-gc';
  const nodeOptions = existingNodeOptions.includes(exposeGcFlag)
    ? existingNodeOptions
    : `${existingNodeOptions} ${exposeGcFlag}`.trim();

  const serverEnv = {
    ...process.env,
    PORT: String(initialServerPort),
    WORKTREE_NAME: worktreeName,
    WORKTREE_ID: worktreeId,
    NODE_OPTIONS: nodeOptions,
    CLAUDE_CODE_UI_DEV: 'true'
  };

  // Step 1: Start server first and wait for it to be ready
  const serverProcess = spawn('npx', ['tsx', 'server/index.ts'], {
    cwd: PROJECT_ROOT,
    env: serverEnv,
    stdio: ['ignore', 'pipe', 'pipe'],  // ignore stdin for background compatibility
    shell: false
  });

  let actualServerPort = null;
  let serverPid = serverProcess.pid;

  // Promise to wait for server ready
  const serverReady = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Server startup timeout (30s)'));
    }, 30000);

    const checkOutput = (data) => {
      const output = data.toString();
      process.stdout.write(output); // Pass through output

      // Look for the ready marker
      const match = output.match(/\[SERVER_READY\] port=(\d+)/);
      if (match) {
        clearTimeout(timeout);
        actualServerPort = parseInt(match[1]);
        resolve(actualServerPort);
      }
    };

    serverProcess.stdout.on('data', checkOutput);
    serverProcess.stderr.on('data', (data) => {
      process.stderr.write(data.toString());
    });

    serverProcess.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });

    serverProcess.on('exit', (code) => {
      if (!actualServerPort) {
        clearTimeout(timeout);
        reject(new Error(`Server exited with code ${code} before becoming ready`));
      }
    });
  });

  try {
    actualServerPort = await serverReady;
    console.log(`\nServer ready on port ${actualServerPort}`);
  } catch (err) {
    console.error(`\nError: ${err.message}`);
    serverProcess.kill();
    process.exit(1);
  }

  // Step 2: Find available client port and start Vite
  const initialClientPort = await findAvailablePort(CLIENT_PORT_START);
  console.log(`Starting client...\n`);

  const clientEnv = {
    ...process.env,
    PORT: String(actualServerPort), // Use actual server port for proxy
    VITE_PORT: String(initialClientPort),
    WORKTREE_NAME: worktreeName,
    WORKTREE_ID: worktreeId
  };

  const viteBin = path.join(PROJECT_ROOT, 'node_modules', '.bin', 'vite');
  const clientProcess = spawn(viteBin, ['--host', '--port', String(initialClientPort)], {
    cwd: PROJECT_ROOT,
    env: clientEnv,
    stdio: ['pipe', 'pipe', 'pipe']  // use pipe for stdin to keep vite running
  });

  let actualClientPort = initialClientPort;
  let clientPid = clientProcess.pid;

  // Wait for Vite to be ready and get actual port
  const clientReady = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      // If timeout, assume initial port worked
      resolve(initialClientPort);
    }, 15000);

    const checkOutput = (data) => {
      const output = data.toString();
      process.stdout.write(output);

      // Vite outputs: "Local:   http://localhost:5174/"
      const match = output.match(/Local:\s+http:\/\/localhost:(\d+)/);
      if (match) {
        clearTimeout(timeout);
        actualClientPort = parseInt(match[1]);
        resolve(actualClientPort);
      }
    };

    // Check both stdout and stderr (Vite may use either)
    clientProcess.stdout.on('data', checkOutput);
    clientProcess.stderr.on('data', (data) => {
      const output = data.toString();
      process.stderr.write(output);

      // Also check stderr for the port
      const match = output.match(/Local:\s+http:\/\/localhost:(\d+)/);
      if (match) {
        clearTimeout(timeout);
        actualClientPort = parseInt(match[1]);
        resolve(actualClientPort);
      }
    });

    clientProcess.on('error', (err) => {
      clearTimeout(timeout);
      reject(new Error(`Failed to start Vite: ${err.message}`));
    });

    clientProcess.on('exit', (code) => {
      if (code !== 0 && code !== null) {
        clearTimeout(timeout);
        reject(new Error(`Vite exited with code ${code}`));
      }
    });
  });

  actualClientPort = await clientReady;

  // Write state file with actual ports
  const state = {
    server: {
      pid: serverPid,
      port: actualServerPort,
      startedAt: new Date().toISOString(),
      worktree: worktreeName,
      command: 'npm run dev'
    },
    client: {
      pid: clientPid,
      port: actualClientPort,
      startedAt: new Date().toISOString()
    },
    env: {
      WORKTREE_NAME: worktreeName,
      WORKTREE_ID: worktreeId
    }
  };

  await writeState(state);
  console.log(`\nState saved to ${STATE_FILE}`);
  console.log(`Server: http://localhost:${actualServerPort}`);
  console.log(`Client: http://localhost:${actualClientPort}\n`);

  // Handle exit - use flag to prevent multiple cleanup attempts
  let cleaningUp = false;
  const cleanup = async (signal) => {
    if (cleaningUp) return;
    cleaningUp = true;
    console.log(`\nShutting down (${signal || 'exit'})...`);
    try { serverProcess.kill(); } catch {}
    try { clientProcess.kill(); } catch {}
    await deleteState();
    process.exit(0);
  };

  // Handle all termination signals
  process.on('SIGINT', () => cleanup('SIGINT'));
  process.on('SIGTERM', () => cleanup('SIGTERM'));
  process.on('SIGHUP', () => cleanup('SIGHUP'));

  // If either process exits, kill the other
  serverProcess.on('exit', async (code) => {
    if (cleaningUp) return;
    cleaningUp = true;
    console.log(`Server exited with code ${code}`);
    try { clientProcess.kill(); } catch {}
    await deleteState();
    process.exit(code || 0);
  });

  clientProcess.on('exit', async (code) => {
    if (cleaningUp) return;
    cleaningUp = true;
    console.log(`Client exited with code ${code}`);
    try { serverProcess.kill(); } catch {}
    await deleteState();
    process.exit(code || 0);
  });
}

/**
 * Kill process by port number
 */
function killByPort(port) {
  try {
    // Use lsof to find PIDs listening on the port, then kill them
    const result = execSync(`lsof -ti:${port}`, { encoding: 'utf8' }).trim();
    if (result) {
      const pids = result.split('\n').filter(Boolean);
      for (const pid of pids) {
        try {
          process.kill(parseInt(pid), 'SIGTERM');
        } catch {
          // Process might have already exited
        }
      }
      return pids;
    }
  } catch {
    // lsof returns error if no process found on port
  }
  return [];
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

  // Stop server by port
  const serverPort = state.server?.port;
  if (serverPort) {
    const killedPids = killByPort(serverPort);
    if (killedPids.length > 0) {
      console.log(`Stopped server on port ${serverPort} (PIDs: ${killedPids.join(', ')})`);
    } else {
      console.log(`No process found on server port ${serverPort}`);
    }
  }

  // Stop client by port
  const clientPort = state.client?.port;
  if (clientPort && clientPort !== serverPort) {
    const killedPids = killByPort(clientPort);
    if (killedPids.length > 0) {
      console.log(`Stopped client on port ${clientPort} (PIDs: ${killedPids.join(', ')})`);
    } else {
      console.log(`No process found on client port ${clientPort}`);
    }
  }

  if (!serverPort && !clientPort) {
    console.log('No ports found in state file.');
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
  console.log(`  URL: http://localhost:${state.client?.port}`);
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
