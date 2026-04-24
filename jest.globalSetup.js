/**
 * Test server management for Jest tests
 * Starts the server before tests and stops it after
 */

import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import net from 'net';
import fs from 'fs';
import os from 'os';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_TEST_PORT = 3001;
const TEST_PORT = Number(process.env.TEST_PORT || DEFAULT_TEST_PORT);
const SERVER_STATE_FILE = path.join(__dirname, '.test-server-state.json');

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
      NO_BROWSER: 'true'
    },
    detached: false,
    stdio: 'pipe'
  });

  // Save the PID for teardown (will update with port later)
  process.env.TEST_PORT = selectedPort.toString();
  fs.writeFileSync(
    SERVER_STATE_FILE,
    JSON.stringify({ pid: serverProcess.pid, port: selectedPort, dbDir: testDbDir, dbPath: testDbPath, configPath: testConfigPath })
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
          fs.writeFileSync(SERVER_STATE_FILE, JSON.stringify({ pid: serverProcess.pid, port: actualPort, dbDir: testDbDir, dbPath: testDbPath, configPath: testConfigPath }));
          serverReady = true;
          clearTimeout(timeout);
          console.log(`Test server is ready on port ${actualPort}`);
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
    const { pid, dbDir } = JSON.parse(stateData);

    // Kill the process
    process.kill(pid, 'SIGTERM');

    // Wait a bit for graceful shutdown
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Try force kill if still running
    try {
      process.kill(pid, 0); // Check if process exists
      process.kill(pid, 'SIGKILL'); // Force kill
    } catch (e) {
      // Process already dead, good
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
