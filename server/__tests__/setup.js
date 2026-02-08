import request from 'supertest';
import WebSocket from 'ws';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Read port from server state file (written by jest.globalSetup.js)
function getTestPort() {
  const stateFile = path.join(__dirname, '..', '..', '.test-server-state.json');
  try {
    const stateData = fs.readFileSync(stateFile, 'utf8');
    const { port } = JSON.parse(stateData);
    return port || 3001;
  } catch (error) {
    console.warn('Could not read test server state file, using default port 3001');
    return 3001;
  }
}

// Test configuration
const TEST_CONFIG = {
  get BASE_URL() { return `http://localhost:${getTestPort()}` },
  get WS_URL() { return `ws://localhost:${getTestPort()}` },
  TEST_USER: {
    username: 'test',
    password: 'test1234'
  },
  TEST_TIMEOUT: 30000
};

// Helper function to get auth token
async function getAuthToken(app) {
  // First check auth status
  const authStatus = await request(TEST_CONFIG.BASE_URL)
    .get('/api/auth/status')
    .expect(200);

  let token = null;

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

  return token;
}

// Helper function for authenticated requests
async function authenticatedRequest(method, path, app) {
  const token = await getAuthToken(app);
  return request(TEST_CONFIG.BASE_URL)[method](path)
    .set('Authorization', `Bearer ${token}`);
}

// Helper function to create WebSocket connection
function createWebSocketConnection(token) {
  return new WebSocket(`${TEST_CONFIG.WS_URL}/ws?token=${token}`);
}

// Helper function to wait for WebSocket message
function waitForWebSocketMessage(ws, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('WebSocket message timeout'));
    }, timeout);

    ws.once('message', (data) => {
      clearTimeout(timer);
      try {
        const message = JSON.parse(data);
        resolve(message);
      } catch (error) {
        resolve(data.toString());
      }
    });
  });
}

// Helper function to clean up test resources
async function cleanupTestResources() {
  // Clean up any test projects, sessions, etc.
  try {
    const token = await getAuthToken();

    // Get all projects and clean up test ones
    const projectsResponse = await request(TEST_CONFIG.BASE_URL)
      .get('/api/projects')
      .set('Authorization', `Bearer ${token}`);

    if (projectsResponse.status === 200) {
      const projects = projectsResponse.body;
      for (const project of projects) {
        if (project.name.includes('test') || project.name.includes('Test')) {
          await request(TEST_CONFIG.BASE_URL)
            .delete(`/api/projects/${project.name}`)
            .set('Authorization', `Bearer ${token}`);
        }
      }
    }
  } catch (error) {
    // Ignore cleanup errors
    console.warn('Cleanup warning:', error.message);
  }
}

// Test utilities
const testUtils = {
  TEST_CONFIG,
  getAuthToken,
  authenticatedRequest,
  createWebSocketConnection,
  waitForWebSocketMessage,
  cleanupTestResources,

  // Common test data
  testProject: {
    path: '/tmp/test-project',
    name: 'test-project'
  },

  testFile: {
    path: 'test.txt',
    content: 'Hello, World!'
  }
};

// Global setup
beforeAll(async () => {
  console.log('Setting up test environment...');
  // Wait a bit for server to be ready
  await new Promise(resolve => setTimeout(resolve, 1000));
});

// Global cleanup
afterAll(async () => {
  console.log('Cleaning up test environment...');
  await cleanupTestResources();
});

// Make utils available to tests
global.testUtils = testUtils;

export default testUtils;