/**
 * Test server management for Jest tests
 * Starts the server before tests and stops it after
 */

import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import net from 'net';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TEST_PORT = process.env.TEST_PORT || 3001;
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
  console.log(`Starting test server on port ${TEST_PORT}...`);

  // Check if port is already in use
  const portAvailable = await isPortAvailable(TEST_PORT);
  if (!portAvailable) {
    console.log(`Port ${TEST_PORT} is already in use, assuming server is running`);
    process.env.TEST_PORT = TEST_PORT.toString();
    return;
  }

  // Start the server (use tsx to run TypeScript files)
  const serverProcess = spawn('npx', ['tsx', 'server/index.ts'], {
    env: {
      ...process.env,
      PORT: TEST_PORT,
      NODE_ENV: 'test',
      DATABASE_PATH: path.join(__dirname, 'test.db'),
      JWT_SECRET: 'test-secret-key',
      NO_BROWSER: 'true'
    },
    detached: false,
    stdio: 'pipe'
  });

  // Save the PID for teardown (will update with port later)
  fs.writeFileSync(SERVER_STATE_FILE, JSON.stringify({ pid: serverProcess.pid, port: TEST_PORT }));

  // Parse server output to find actual port
  let serverReady = false;
  let actualPort = TEST_PORT;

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
          fs.writeFileSync(SERVER_STATE_FILE, JSON.stringify({ pid: serverProcess.pid, port: actualPort }));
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
      console.error(`[Server Error]: ${data.toString()}`);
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
    const { pid } = JSON.parse(stateData);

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
    console.log('Test server stopped');
  } catch (error) {
    console.log('Error stopping test server:', error.message);
  }

  // Clean up test database
  try {
    const testDbPath = path.join(__dirname, 'test.db');
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
  } catch (e) {
    // Ignore
  }
}

export default setup;