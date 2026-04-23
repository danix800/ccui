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

describe('GET /api/version', () => {
  const BASE_URL = `http://localhost:${getTestPort()}`;

  it('should return git version information without authentication', async () => {
    const response = await request(BASE_URL).get('/api/version').expect(200);

    expect(response.body).toHaveProperty('branch');
    expect(response.body).toHaveProperty('headCommit');
    expect(response.body).toHaveProperty('startedCommit');
    expect(response.body).toHaveProperty('dirty');
    expect(response.body).toHaveProperty('drifted');

    // Branch should be a non-empty string
    expect(typeof response.body.branch).toBe('string');
    expect(response.body.branch.length).toBeGreaterThan(0);

    // headCommit should be a 7-character hex string
    expect(typeof response.body.headCommit).toBe('string');
    expect(response.body.headCommit).toMatch(/^[0-9a-f]{7}$/);

    // startedCommit should be a 7-character hex string
    expect(typeof response.body.startedCommit).toBe('string');
    expect(response.body.startedCommit).toMatch(/^[0-9a-f]{7}$/);

    // dirty and drifted should be booleans
    expect(typeof response.body.dirty).toBe('boolean');
    expect(typeof response.body.drifted).toBe('boolean');
  });

  it('should optionally include tag information', async () => {
    const response = await request(BASE_URL).get('/api/version').expect(200);

    // Tag is optional, but if present, should be a string
    if (response.body.tag !== undefined) {
      expect(typeof response.body.tag).toBe('string');
    }
  });
});
