import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import request from 'supertest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Read port from server state file
function getTestPort(): number {
  if (process.env.TEST_PORT) {
    const port = Number(process.env.TEST_PORT);
    if (Number.isFinite(port) && port > 0) {
      return port;
    }
  }
  const stateFile = path.join(__dirname, '..', '..', '.test-server-state.json');
  try {
    const stateData = fs.readFileSync(stateFile, 'utf8');
    const { port } = JSON.parse(stateData);
    return port || 3001;
  } catch (_error) {
    return 3001;
  }
}

describe('Simple API Test', () => {
  const BASE_URL = `http://localhost:${getTestPort()}`;

  it('should respond to health check endpoint', async () => {
    const response = await request(BASE_URL).get('/health').expect(200);

    expect(response.body).toHaveProperty('status', 'ok');
    expect(response.body).toHaveProperty('timestamp');
  });

  it('should respond to auth status endpoint', async () => {
    const response = await request(BASE_URL).get('/api/auth/status').expect(200);

    expect(response.body).toHaveProperty('needsSetup');
    expect(response.body).toHaveProperty('isAuthenticated');
  });
});
