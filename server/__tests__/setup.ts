import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import request from 'supertest';
import WebSocket from 'ws';

const _setupFilename = fileURLToPath(import.meta.url);
const _setupDirname = path.dirname(_setupFilename);

// Read port from server state file (written by jest.globalSetup.js)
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
    return port || 3001;
  } catch (_error) {
    console.warn('Could not read test server state file, using default port 3001');
    return 3001;
  }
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

// Global setup
beforeAll(async () => {
  console.log('Setting up test environment...');
  // Wait a bit for server to be ready
  await new Promise((resolve) => setTimeout(resolve, 1000));
});

// Global cleanup
afterAll(async () => {
  console.log('Cleaning up test environment...');
  await cleanupTestResources();
});

// Make utils available to tests
(globalThis as any).testUtils = testUtils;

export default testUtils;
