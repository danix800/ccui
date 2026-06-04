import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import request from 'supertest';
import WebSocket from 'ws';

const _setupFilename = fileURLToPath(import.meta.url);
const _setupDirname = path.dirname(_setupFilename);

// Point the worker process at the SAME migrated DB the test server is using.
//
// Why: tests that import `db` from '@server/database/connection' directly
// (e.g. server/__tests__/regressions/fts5-delete-trigger.test.ts and
// server/__tests__/services/session-orchestrator.test.ts) bypass the HTTP
// layer and touch the SQLite connection in-process. Without this, the
// connection module reads `process.env.DATABASE_PATH` (which is only set
// inside the test-server child process spawned by jest.globalSetup.js) and
// falls back to `server/database/auth.db` — the worktree-local dev DB,
// whose schema may be stale or absent. The test server runs migrations on
// its DB at startup; pointing the worker at the same file gives tests a
// fully-migrated schema with zero schema drift between server and runner.
//
// Must run before any other module top-level code requires
// '@server/database/connection' (which opens the connection eagerly at
// module load). `setupFilesAfterEnv` runs synchronously before each test
// file's imports, so setting the env var here is safe.
(function ensureTestDatabasePath(): void {
  if (process.env.DATABASE_PATH) return; // Respect explicit override.
  try {
    const stateFile = path.join(_setupDirname, '..', '..', '.test-server-state.json');
    const stateData = fs.readFileSync(stateFile, 'utf8');
    const parsed = JSON.parse(stateData) as { dbPath?: unknown };
    if (typeof parsed.dbPath === 'string' && parsed.dbPath.length > 0) {
      process.env.DATABASE_PATH = parsed.dbPath;
    }
  } catch {
    // State file missing — globalSetup may not have run yet (e.g. typecheck).
    // Let connection.ts surface the default-path behavior and fail loudly
    // if a real test tries to read the DB.
  }
})();

// Read port from server state file (written by jest.globalSetup.js)
// NEVER falls back to a default port — if the state file is missing, tests must fail
// rather than silently connecting to a dev server and polluting the dev database.
function getTestPort(): number {
  if (process.env.TEST_PORT) {
    const port = Number(process.env.TEST_PORT);
    if (Number.isFinite(port) && port > 0) {
      return port;
    }
  }
  const stateFile = path.join(_setupDirname, '..', '..', '.test-server-state.json');
  try {
    const stateData = fs.readFileSync(stateFile, 'utf8');
    const { port } = JSON.parse(stateData);
    if (port && Number.isFinite(Number(port)) && Number(port) > 0) {
      return Number(port);
    }
  } catch (_error) {
    // Fall through to error
  }
  throw new Error(
    'TEST SERVER NOT FOUND: Could not determine test server port. ' +
      'Ensure jest.globalSetup.js ran successfully. ' +
      'DO NOT fall back to a default port — that may be the dev server.'
  );
}

interface TestConfig {
  readonly BASE_URL: string;
  readonly WS_URL: string;
  readonly TEST_USER: {
    username: string;
    password: string;
  };
  readonly TEST_TIMEOUT: number;
}

// Test configuration
const TEST_CONFIG: TestConfig = {
  get BASE_URL() {
    return `http://localhost:${getTestPort()}`;
  },
  get WS_URL() {
    return `ws://localhost:${getTestPort()}`;
  },
  TEST_USER: {
    username: 'test',
    password: 'test1234',
  },
  TEST_TIMEOUT: 30000,
};

// Helper function to get auth token
async function getAuthToken(_app?: any): Promise<string> {
  // First check auth status
  const authStatus = await request(TEST_CONFIG.BASE_URL).get('/api/auth/status').expect(200);

  let token: string | null = null;

  // If setup is needed, register first
  if (authStatus.body.needsSetup) {
    const registerResponse = await request(TEST_CONFIG.BASE_URL)
      .post('/api/auth/register')
      .send(TEST_CONFIG.TEST_USER)
      .expect(200);

    token = registerResponse.body.token;
  } else {
    // Otherwise login
    const loginResponse = await request(TEST_CONFIG.BASE_URL)
      .post('/api/auth/login')
      .send(TEST_CONFIG.TEST_USER)
      .expect(200);

    token = loginResponse.body.token;
  }

  return token!;
}

// Helper function for authenticated requests
async function authenticatedRequest(method: string, path: string, app?: any) {
  const token = await getAuthToken(app);
  const requestMethod = (request(TEST_CONFIG.BASE_URL) as any)[method];
  return requestMethod(path).set('Authorization', `Bearer ${token}`);
}

// Helper function to create WebSocket connection
function createWebSocketConnection(token: string): WebSocket {
  return new WebSocket(`${TEST_CONFIG.WS_URL}/ws?token=${token}`);
}

// Helper function to wait for WebSocket message
function waitForWebSocketMessage(ws: WebSocket, timeout = 5000): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('WebSocket message timeout'));
    }, timeout);

    ws.once('message', (data) => {
      clearTimeout(timer);
      try {
        const message = JSON.parse(data.toString());
        resolve(message);
      } catch (_error) {
        resolve(data.toString());
      }
    });
  });
}

// Track projects created during tests so cleanup only removes what we created
const createdTestProjects: string[] = [];

function trackTestProject(projectName: string): void {
  if (!createdTestProjects.includes(projectName)) {
    createdTestProjects.push(projectName);
  }
}

// Helper function to clean up test resources
async function cleanupTestResources(): Promise<void> {
  if (createdTestProjects.length === 0) return;

  try {
    const token = await getAuthToken();

    for (const projectName of createdTestProjects) {
      await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${projectName}?force=true`)
        .set('Authorization', `Bearer ${token}`);
    }
    createdTestProjects.length = 0;
  } catch (error) {
    // Ignore cleanup errors
    console.warn('Cleanup warning:', (error as Error).message);
  }
}

// Test utilities interface
interface TestUtils {
  TEST_CONFIG: TestConfig;
  getAuthToken: () => Promise<string>;
  authenticatedRequest: (method: string, path: string, app?: any) => any;
  createWebSocketConnection: (token: string) => WebSocket;
  waitForWebSocketMessage: (ws: WebSocket, timeout?: number) => Promise<any>;
  cleanupTestResources: () => Promise<void>;
  trackTestProject: (projectName: string) => void;
  testProject: {
    path: string;
    name: string;
  };
  testFile: {
    path: string;
    content: string;
  };
}

// Test utilities
const testUtils: TestUtils = {
  TEST_CONFIG,
  getAuthToken,
  authenticatedRequest,
  createWebSocketConnection,
  waitForWebSocketMessage,
  cleanupTestResources,
  trackTestProject,

  // Common test data
  testProject: {
    path: '/tmp/test-project',
    name: 'test-project',
  },

  testFile: {
    path: 'test.txt',
    content: 'Hello, World!',
  },
};

// Global setup — verify we're connected to the test server, not the dev server
// Explicit 60s timeout: retries can take up to 10 × 3.5s ≈ 35s under load
beforeAll(async () => {
  const port = getTestPort();
  const maxRetries = 10;
  let lastError: Error | null = null;

  for (let i = 0; i < maxRetries; i++) {
    try {
      const response = await request(TEST_CONFIG.BASE_URL).get('/health/identity').timeout(3000);

      if (response.status !== 200) {
        throw new Error(`Health identity check returned ${response.status}`);
      }

      if (!response.body.isTestServer) {
        throw new Error(
          `SAFETY: Connected to a NON-TEST server on port ${port}! ` +
            `NODE_ENV=${response.body.nodeEnv}. Aborting to prevent dev DB pollution.`
        );
      }

      console.log(`Test server verified: port=${port}, pid=${response.body.pid}`);
      return; // Success
    } catch (error) {
      if ((error as Error).message.startsWith('SAFETY:')) {
        throw error; // Don't retry safety errors
      }
      lastError = error as Error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  throw new Error(
    `Failed to verify test server after ${maxRetries} retries: ${lastError?.message}`
  );
}, 60000);

// Global cleanup
afterAll(async () => {
  console.log('Cleaning up test environment...');
  await cleanupTestResources();
});

// Make utils available to tests
(globalThis as any).testUtils = testUtils;

export default testUtils;
