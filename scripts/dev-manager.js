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
import fsSync from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const CCUI_DIR = path.join(PROJECT_ROOT, '.claude-code-ui');
const STATE_FILE = path.join(CCUI_DIR, 'dev-server.json');
const LOG_FILE = path.join(CCUI_DIR, 'server.log');

fsSync.mkdirSync(CCUI_DIR, { recursive: true });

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
      const result = execSync(`lsof -ti:${port} -sTCP:LISTEN`, {
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      }).trim();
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
 * Poll the log file for a pattern, printing new content to terminal.
 * Returns the regex match and final file position.
 */
function waitForLogPattern(pattern, startPos, timeoutMs, processToWatch) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      clearInterval(interval);
      reject(new Error(`Timeout waiting for ready signal (${timeoutMs / 1000}s)`));
    }, timeoutMs);

    let pos = startPos;
    let exited = false;

    if (processToWatch) {
      processToWatch.on('exit', (code) => {
        exited = true;
        clearTimeout(timeout);
        clearInterval(interval);
        reject(new Error(`Process exited with code ${code} before becoming ready`));
      });
    }

    const check = () => {
      if (exited) return;
      try {
        const stat = fsSync.statSync(LOG_FILE);
        if (stat.size > pos) {
          const buf = Buffer.alloc(stat.size - pos);
          const fd = fsSync.openSync(LOG_FILE, 'r');
          fsSync.readSync(fd, buf, 0, buf.length, pos);
          fsSync.closeSync(fd);
          const text = buf.toString();
          pos += buf.length;

          // Print to terminal during startup
          process.stdout.write(text);

          const match = text.match(pattern);
          if (match) {
            clearTimeout(timeout);
            clearInterval(interval);
            resolve({ match, pos });
          }
        }
      } catch {
        // File might not exist yet or be locked, retry
      }
    };

    const interval = setInterval(check, 200);
    check(); // Run immediately first
  });
}

/**
 * Start the server in background (detached mode).
 * @param {object} options
 * @param {boolean} options.prod - Production mode: build frontend first, server-only (no Vite client)
 */
async function start({ prod = false } = {}) {
  const mode = prod ? 'production' : 'development';
  console.log(`Starting ${mode} server...\n`);

  // Check if already running
  const existingState = await readState();
  if (existingState) {
    const serverRunning = existingState.server?.pid && isProcessRunning(existingState.server.pid);
    const clientRunning = existingState.client?.pid && isProcessRunning(existingState.client.pid);

    if (serverRunning || clientRunning) {
      console.error('Error: Server is already running!');
      console.error(
        `  Server: PID ${existingState.server?.pid}, port ${existingState.server?.port}, http://localhost:${existingState.server?.port}`
      );
      if (existingState.client?.port) {
        console.error(
          `  Client: PID ${existingState.client?.pid}, port ${existingState.client?.port}, http://localhost:${existingState.client?.port}`
        );
      }
      console.error('\nUse "npm run dev:stop" to stop the existing server first.');
      process.exit(1);
    }

    // Stale state file, clean it up
    console.log('Cleaning up stale state file...');
    await deleteState();
  }

  // In production mode, build frontend first
  if (prod) {
    console.log('Building frontend...\n');
    try {
      execSync('npx vite build', {
        cwd: PROJECT_ROOT,
        stdio: 'inherit',
      });
      console.log('');
    } catch {
      console.error('Build failed. Aborting.');
      process.exit(1);
    }
  }

  const worktreeName = await getWorktreeName();
  const worktreeId = generateId();
  const initialServerPort = await findAvailablePort(SERVER_PORT_START);

  console.log(`Worktree: ${worktreeName}`);
  console.log(`Starting server...\n`);

  // Write separator to log file
  const timestamp = new Date().toISOString();
  fsSync.appendFileSync(LOG_FILE, `\n=== Server started (${mode}) at ${timestamp} ===\n`);
  const startPos = fsSync.statSync(LOG_FILE).size;

  // Open log file fd (inherited by child processes for direct writing)
  const logFd = fsSync.openSync(LOG_FILE, 'a');

  // Track spawned processes for cleanup on startup failure
  let serverProcess = null;
  let clientProcess = null;

  const startupCleanup = (signal) => {
    console.log(`\nStartup interrupted (${signal}), cleaning up...`);
    if (serverProcess)
      try {
        process.kill(-serverProcess.pid, 'SIGTERM');
      } catch {}
    if (clientProcess)
      try {
        process.kill(-clientProcess.pid, 'SIGTERM');
      } catch {}
    try {
      fsSync.closeSync(logFd);
    } catch {}
    deleteState().then(() => process.exit(1));
  };

  process.on('SIGINT', () => startupCleanup('SIGINT'));
  process.on('SIGTERM', () => startupCleanup('SIGTERM'));

  // Prepare environment for server
  // Include --expose-gc so the /api/debug/memory/gc endpoint can trigger GC
  const existingNodeOptions = process.env.NODE_OPTIONS || '';
  const exposeGcFlag = '--expose-gc';
  const nodeOptions = existingNodeOptions.includes(exposeGcFlag)
    ? existingNodeOptions
    : `${existingNodeOptions} ${exposeGcFlag}`.trim();

  const serverEnv = {
    ...process.env,
    NODE_ENV: prod ? 'production' : 'development',
    PORT: String(initialServerPort),
    WORKTREE_NAME: worktreeName,
    WORKTREE_ID: worktreeId,
    NODE_OPTIONS: nodeOptions,
  };

  // In dev mode, set CLAUDE_CODE_UI_DEV so server proxies to Vite
  if (!prod) {
    serverEnv.CLAUDE_CODE_UI_DEV = 'true';
  }

  // Start server (detached, output to log file)
  serverProcess = spawn('npx', ['tsx', 'server/index.ts'], {
    cwd: PROJECT_ROOT,
    env: serverEnv,
    stdio: ['ignore', logFd, logFd],
    detached: true,
    shell: false,
  });

  const serverPid = serverProcess.pid;

  // Wait for server ready by polling the log file
  let actualServerPort;
  try {
    const result = await waitForLogPattern(
      /\[SERVER_READY\] port=(\d+)/,
      startPos,
      30000,
      serverProcess
    );
    actualServerPort = parseInt(result.match[1]);
    console.log(`\nServer ready on port ${actualServerPort}`);
  } catch (err) {
    console.error(`\nError: ${err.message}`);
    try {
      process.kill(-serverProcess.pid, 'SIGTERM');
    } catch {}
    try {
      fsSync.closeSync(logFd);
    } catch {}
    process.exit(1);
  }

  // In dev mode, also start Vite client
  let clientPid = null;
  let actualClientPort = null;

  if (!prod) {
    const initialClientPort = await findAvailablePort(CLIENT_PORT_START);
    console.log(`Starting client...\n`);

    const clientEnv = {
      ...process.env,
      PORT: String(actualServerPort), // Use actual server port for proxy
      VITE_PORT: String(initialClientPort),
      WORKTREE_NAME: worktreeName,
      WORKTREE_ID: worktreeId,
    };

    const viteBin = path.join(PROJECT_ROOT, 'node_modules', '.bin', 'vite');
    clientProcess = spawn(viteBin, ['--host', '--port', String(initialClientPort)], {
      cwd: PROJECT_ROOT,
      env: clientEnv,
      stdio: ['ignore', logFd, logFd],
      detached: true,
    });

    clientPid = clientProcess.pid;

    // Wait for Vite ready by polling the log file
    actualClientPort = initialClientPort;
    try {
      const currentPos = fsSync.statSync(LOG_FILE).size;
      const result = await waitForLogPattern(
        /Local:\s+http:\/\/localhost:(\d+)/,
        currentPos,
        15000,
        clientProcess
      );
      actualClientPort = parseInt(result.match[1]);
    } catch {
      // Timeout is OK, assume initial port worked
    }
  }

  // Capture git commit at startup for drift detection
  // PGE F-I4: also expose `headCommit` and `headCommitAt` so harness handlers
  // can flag dev-server-vs-source drift in Evaluator audit issues.
  let startCommitSha = 'unknown';
  let headCommitAt = null;
  try {
    startCommitSha = execSync('git rev-parse --short=7 HEAD', { encoding: 'utf-8' }).trim();
  } catch {
    // Git not available or not a git repo
  }
  try {
    headCommitAt = execSync('git show -s --format=%cI HEAD', { encoding: 'utf-8' }).trim();
  } catch {
    headCommitAt = null;
  }

  // Write state file
  const state = {
    server: {
      pid: serverPid,
      port: actualServerPort,
      startedAt: new Date().toISOString(),
      worktree: worktreeName,
      command: prod ? 'npm run start' : 'npm run dev',
      mode,
      commitSha: startCommitSha,
      headCommit: startCommitSha,
      headCommitAt,
      log: path.join(PROJECT_ROOT, '.claude-code-ui', 'server.log'),
    },
    env: {
      WORKTREE_NAME: worktreeName,
      WORKTREE_ID: worktreeId,
    },
  };

  if (!prod) {
    state.client = {
      pid: clientPid,
      port: actualClientPort,
      startedAt: new Date().toISOString(),
    };
  }

  await writeState(state);

  // Print summary
  const url = prod
    ? `http://localhost:${actualServerPort}`
    : `http://localhost:${actualClientPort}`;
  console.log(`\nState saved to ${STATE_FILE}`);
  console.log(`Mode: ${mode}`);
  console.log(`URL: ${url}`);
  console.log(`Server: http://localhost:${actualServerPort}`);
  if (!prod) {
    console.log(`Client: http://localhost:${actualClientPort}`);
  }
  console.log(`Log: ${LOG_FILE}`);
  console.log('\nServer is running in background. Use "npm run dev:stop" to stop.');

  // Detach child processes and exit immediately.
  // Explicit process.exit(0) is required because the SIGINT/SIGTERM
  // signal handlers registered during startup keep the event loop alive.
  serverProcess.unref();
  if (clientProcess) clientProcess.unref();
  fsSync.closeSync(logFd);
  process.exit(0);
}

/**
 * Kill process by port number
 */
function killByPort(port) {
  try {
    // Use lsof to find PIDs LISTENING on the port, then kill them.
    // The -sTCP:LISTEN filter is critical: without it, lsof returns ALL
    // processes with connections to this port, including browser processes
    // (e.g. Chrome's Network Service). Killing Chrome's Network Service
    // drops ALL WebSocket connections across ALL tabs, causing Vite HMR
    // disconnects and full-page reloads in unrelated worktree dev servers.
    const result = execSync(`lsof -ti:${port} -sTCP:LISTEN`, { encoding: 'utf8' }).trim();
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
    console.log('\nNo .claude-code-ui/dev-server.json found.');
    return;
  }

  const serverRunning = state.server?.pid && isProcessRunning(state.server.pid);
  const clientRunning = state.client?.pid && isProcessRunning(state.client.pid);
  const isRunning = serverRunning || clientRunning;
  const mode = state.server?.mode || 'development';

  console.log(`Status: ${isRunning ? 'Running' : 'Stopped (stale state)'}`);
  console.log(`Mode: ${mode}`);
  console.log('');
  console.log('Server:');
  console.log(`  Port: ${state.server?.port}`);
  console.log(`  PID: ${state.server?.pid} (${serverRunning ? 'running' : 'not running'})`);
  console.log(`  Started: ${state.server?.startedAt}`);
  console.log(`  Worktree: ${state.server?.worktree}`);

  if (state.client) {
    console.log('');
    console.log('Client:');
    console.log(`  URL: http://localhost:${state.client?.port}`);
    console.log(`  Port: ${state.client?.port}`);
    console.log(`  PID: ${state.client?.pid} (${clientRunning ? 'running' : 'not running'})`);
  }

  console.log('');
  console.log('Environment:');
  console.log(`  WORKTREE_NAME: ${state.env?.WORKTREE_NAME}`);
  console.log(`  WORKTREE_ID: ${state.env?.WORKTREE_ID}`);

  if (!isRunning) {
    console.log('\nNote: State file exists but processes are not running.');
    console.log('Run "npm run dev:stop" to clean up, or "npm run dev:start" to start fresh.');
  }
}

/**
 * Restart the server (stop then start)
 */
async function restart({ prod = false } = {}) {
  await stop();
  console.log('');
  await start({ prod });
}

// Main
const command = process.argv[2];
const flags = process.argv.slice(3);
const prod = flags.includes('--prod');

switch (command) {
  case 'start':
    start({ prod });
    break;
  case 'stop':
    stop();
    break;
  case 'restart':
    restart({ prod });
    break;
  case 'status':
    status();
    break;
  default:
    console.log('Usage: node scripts/dev-manager.js <command> [--prod]');
    console.log('');
    console.log('Commands:');
    console.log('  start     Start the server (background)');
    console.log('  stop      Stop the server');
    console.log('  restart   Restart the server');
    console.log('  status    Show server status');
    console.log('');
    console.log('Flags:');
    console.log('  --prod    Production mode (build frontend, server-only, no Vite)');
    process.exit(1);
}
