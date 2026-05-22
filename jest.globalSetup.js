/**
 * Test server management for Jest tests
 * Starts the server before tests and stops it after
 */

import { spawn, execSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import net from 'net';
import fs from 'fs';
import os from 'os';
import Database from 'better-sqlite3';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_TEST_PORT = 3001;
const TEST_PORT = Number(process.env.TEST_PORT || DEFAULT_TEST_PORT);
const SERVER_STATE_FILE = path.join(__dirname, '.test-server-state.json');

/**
 * Seed session_metadata rows so harness tests can create feature lists.
 * fl_create validates that sessionId exists in session_metadata; without these
 * seeds, any test calling POST /harness/feature-lists would get 400.
 *
 * Uses a separate better-sqlite3 connection (WAL mode handles concurrency with
 * the running test server process).
 */
function seedTestSessionMetadata(dbPath) {
  const testSessionIds = [
    'test-session-1', 'test-session-2',
    'test-validation', 'test-dep-validation',
    'planner-1', 'planner-dep',
    'budget-planner', 'budget-planner-2',
    'assign-planner',
    'lock-planner', 'unlock-planner',
    'dep-planner', 'dep-planner-2', 'dep-get-planner',
    'approval-planner-1', 'approval-planner-2',
  ];

  const db = new Database(dbPath);
  db.pragma('busy_timeout = 5000');
  const stmt = db.prepare(
    'INSERT OR IGNORE INTO session_metadata (session_id, project_path) VALUES (?, ?)'
  );
  for (const sid of testSessionIds) {
    stmt.run(sid, '/tmp/test-project');
  }
  db.close();
}

// Check if port is available
async function isPortAvailable(port) {
  return new Promise((resolve) => {
    const tester = net.createServer()
      .once('error', () => resolve(false))
      .once('listening', () => {
        tester.close();
        resolve(true);
      })
      .listen(port, '127.0.0.1');
  });
}

// Wait for server to be ready and get the actual port
async function waitForServer(startPort, timeout = 30000) {
  const startTime = Date.now();

  while (Date.now() - startTime < timeout) {
    // Check multiple ports the server might be using
    for (let port = startPort; port < startPort + 100; port++) {
      const available = await isPortAvailable(port);
      if (!available) {
        // Port is in use, server might be ready
        return port;
      }
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  throw new Error(`Server failed to start on any port from ${startPort} within ${timeout}ms`);
}

// Start test server
export async function setup() {
  let desiredPort = Number.isFinite(TEST_PORT) ? TEST_PORT : DEFAULT_TEST_PORT;
  if (desiredPort <= 0) desiredPort = DEFAULT_TEST_PORT;

  // Always pick a free port; don't assume an existing server is the test server.
  const findFreePortInRange = async (startPort, range) => {
    for (let port = startPort; port < startPort + range; port++) {
      // eslint-disable-next-line no-await-in-loop
      if (await isPortAvailable(port)) {
        return port;
      }
    }
    return null;
  };

  let selectedPort = await findFreePortInRange(desiredPort, 100);
  if (!selectedPort) {
    // Avoid hot ranges (3000-3100 is often used by dev servers in this workspace).
    // Pick a random high port and scan a larger range.
    const randomStart = 10000 + Math.floor(Math.random() * 50000);
    selectedPort = await findFreePortInRange(randomStart, 1000);
  }

  if (!selectedPort) {
    throw new Error('No available port found for Jest test server');
  }

  console.log(`Starting test server on port ${selectedPort}...`);

  // Create isolated temp directory for test database and project config
  const testDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccui-test-'));
  const testDbPath = path.join(testDbDir, 'test.db');
  const testConfigPath = path.join(testDbDir, 'project-config.json');

  // Create V8 coverage output directory inside testDbDir
  const v8CoverageDir = path.join(testDbDir, 'v8-coverage');
  fs.mkdirSync(v8CoverageDir, { recursive: true });

  // Start the server (use tsx to run TypeScript files)
  // Avoid `tsx` CLI IPC server (can fail in sandboxed environments); use Node's import hook instead.
  const serverProcess = spawn('node', ['--import', 'tsx', 'server/index.ts'], {
    env: {
      ...process.env,
      PORT: selectedPort,
      NODE_ENV: 'test',
      DATABASE_PATH: testDbPath,
      PROJECT_CONFIG_PATH: testConfigPath,
      JWT_SECRET: 'test-secret-key',
      NO_BROWSER: 'true',
      NODE_V8_COVERAGE: v8CoverageDir
    },
    detached: false,
    stdio: 'pipe'
  });

  // Save the PID for teardown (will update with port later)
  process.env.TEST_PORT = selectedPort.toString();
  fs.writeFileSync(
    SERVER_STATE_FILE,
    JSON.stringify({ pid: serverProcess.pid, port: selectedPort, dbDir: testDbDir, dbPath: testDbPath, configPath: testConfigPath, v8CoverageDir })
  );

  // Parse server output to find actual port
  let serverReady = false;
  let actualPort = selectedPort;

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Server startup timeout after 60s'));
    }, 60000);

    serverProcess.stdout.on('data', (data) => {
      const output = data.toString();

      // Look for server ready message
      if (output.includes('[SERVER_READY]')) {
        const portMatch = output.match(/port=(\d+)/);
        if (portMatch) {
          actualPort = parseInt(portMatch[1]);
          process.env.TEST_PORT = actualPort.toString();
          // Update state file with actual port
          fs.writeFileSync(SERVER_STATE_FILE, JSON.stringify({ pid: serverProcess.pid, port: actualPort, dbDir: testDbDir, dbPath: testDbPath, configPath: testConfigPath, v8CoverageDir }));
          serverReady = true;
          clearTimeout(timeout);
          console.log(`Test server is ready on port ${actualPort}`);

          // Seed session_metadata for harness tests that call fl_create.
          // fl_create validates sessionId exists in session_metadata.
          seedTestSessionMetadata(testDbPath);

          resolve();
        }
      }

      if (process.env.DEBUG_TESTS) {
        console.log(`[Server]: ${output}`);
      }
    });

    serverProcess.stderr.on('data', (data) => {
      // Server logs are noisy during tests (expected error paths, WARN/INFO on stderr).
      // Only show when explicitly debugging: DEBUG_TESTS=1 npm run test:backend
      if (process.env.DEBUG_TESTS) {
        console.error(`[Test Server]: ${data.toString()}`);
      }
    });

    serverProcess.on('error', (error) => {
      clearTimeout(timeout);
      reject(new Error(`Failed to start server: ${error.message}`));
    });

    serverProcess.on('exit', (code, signal) => {
      clearTimeout(timeout);
      reject(new Error(`Server exited with code ${code}, signal ${signal}`));
    });
  });
}

// Stop test server
export async function teardown() {
  console.log('Stopping test server...');

  try {
    // Read the server state
    const stateData = fs.readFileSync(SERVER_STATE_FILE, 'utf8');
    const { pid, dbDir, v8CoverageDir } = JSON.parse(stateData);

    // Kill the process
    process.kill(pid, 'SIGTERM');

    // Wait for the process to exit gracefully.
    // V8 writes coverage data only on clean exit — SIGKILL prevents it.
    // Give up to 10 seconds for graceful shutdown before force-killing.
    let processExited = false;
    for (let i = 0; i < 20; i++) {
      await new Promise(resolve => setTimeout(resolve, 500));
      try {
        process.kill(pid, 0); // Check if process still exists
      } catch (e) {
        processExited = true;
        break;
      }
    }

    // Force kill only as last resort (this prevents V8 coverage from being written)
    if (!processExited) {
      console.warn('Warning: Server did not exit gracefully after 10s, sending SIGKILL (V8 coverage may be lost)');
      try {
        process.kill(pid, 'SIGKILL');
      } catch (e) {
        // Process already dead
      }
    }

    // Convert V8 coverage to lcov before cleaning up dbDir (v8CoverageDir is inside dbDir)
    if (v8CoverageDir && fs.existsSync(v8CoverageDir)) {
      try {
        const coverageFiles = fs.readdirSync(v8CoverageDir);
        if (coverageFiles.length > 0) {
          console.log(`Converting V8 coverage from ${v8CoverageDir} (${coverageFiles.length} files)...`);
          execSync(
            `npx c8 report --temp-directory="${v8CoverageDir}" --reporter=lcov --reports-dir=.claude-code-ui/coverage/server --include='server/**'`,
            { cwd: __dirname, encoding: 'utf-8', timeout: 30000 }
          );
          const lcovPath = path.join(__dirname, '.claude-code-ui/coverage/server', 'lcov.info');
          if (fs.existsSync(lcovPath)) {
            const lcovSize = fs.statSync(lcovPath).size;
            console.log(`Server V8 coverage written to .claude-code-ui/coverage/server/lcov.info (${lcovSize} bytes)`);
          }
        } else {
          console.log('No V8 coverage data files found — skipping conversion');
        }
      } catch (e) {
        console.warn('Warning: Failed to convert V8 coverage:', e.message);
      }
    }

    // Clean up state file
    fs.unlinkSync(SERVER_STATE_FILE);

    // Clean up isolated test database directory
    if (dbDir && dbDir.startsWith(os.tmpdir())) {
      try {
        fs.rmSync(dbDir, { recursive: true, force: true });
        console.log(`Cleaned up test DB dir: ${dbDir}`);
      } catch (e) {
        console.warn(`Warning: Could not clean up test DB dir ${dbDir}:`, e.message);
      }
    }

    console.log('Test server stopped');
  } catch (error) {
    console.log('Error stopping test server:', error.message);
  }
}

export default setup;
