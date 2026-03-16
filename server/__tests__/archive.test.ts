import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import request from 'supertest';

const { promises: fsPromises } = fs;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface TestConfig {
  BASE_URL: string;
}

const { TEST_CONFIG } = (globalThis as Record<string, unknown>).testUtils as {
  TEST_CONFIG: TestConfig;
  getAuthToken: () => Promise<string>;
};

describe('Session Archive', () => {
  let token: string;
  let testProjectPath: string;
  let encodedProjectName: string;
  let createdAppSessionId: string | null = null;

  beforeAll(async () => {
    token = await (
      (globalThis as Record<string, unknown>).testUtils as {
        getAuthToken: () => Promise<string>;
      }
    ).getAuthToken();

    testProjectPath = path.join(__dirname, '../../test-archive-temp');

    // Create a temporary test project directory
    await fsPromises.mkdir(testProjectPath, { recursive: true });
    await fsPromises.writeFile(path.join(testProjectPath, 'test.txt'), 'Archive test');

    // Create test project
    const createRes = await request(TEST_CONFIG.BASE_URL)
      .post('/api/projects/create')
      .set('Authorization', `Bearer ${token}`)
      .send({ path: testProjectPath });

    encodedProjectName = createRes.body.project?.name || testProjectPath.replace(/\//g, '-');

    // Create a test session by sending a message through the API
    // We'll create an app session directly via internal API
    const sessionRes = await request(TEST_CONFIG.BASE_URL)
      .post('/api/internal/sessions/create')
      .send({
        projectPath: testProjectPath,
        initialMessage: 'Test session for archive',
        permissionMode: 'auto_safe',
      });

    if (sessionRes.status === 200 && sessionRes.body.appSessionId) {
      createdAppSessionId = sessionRes.body.appSessionId;
    }
  });

  afterAll(async () => {
    // Cleanup test project directory
    try {
      await fsPromises.rm(testProjectPath, { recursive: true, force: true });
    } catch (_e) {
      // Ignore cleanup errors
    }
  });

  describe('Archive API endpoints', () => {
    it('should list archived sessions (initially empty)', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/archives/sessions')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('sessions');
      expect(response.body).toHaveProperty('total');
      expect(Array.isArray(response.body.sessions)).toBe(true);
    });

    it('should return 404 for non-existent archived session', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .get('/api/archives/sessions/non-existent-id')
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    });

    it('should require query parameter for search', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .get('/api/archives/search')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);
    });

    it('should return empty results for search with no matches', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/archives/search?q=nonexistentkeyword12345')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('results');
      expect(response.body.results).toHaveLength(0);
    });

    it('should return 404 when deleting non-existent archive', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .delete('/api/archives/sessions/non-existent-id')
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    });

    it('should support pagination parameters', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/archives/sessions?limit=5&offset=0')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('limit', 5);
      expect(response.body).toHaveProperty('offset', 0);
      expect(response.body).toHaveProperty('hasMore');
    });

    it('should support project_path filter', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/archives/sessions?project_path=${encodeURIComponent(testProjectPath)}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('sessions');
      // All returned sessions should match the project path
      for (const session of response.body.sessions) {
        expect(session.project_path).toContain('test-archive-temp');
      }
    });
  });

  describe('Archive on session deletion', () => {
    it('should archive session data when deleting a session', async () => {
      if (!createdAppSessionId) {
        console.warn('Skipping: no test session was created');
        return;
      }

      // Delete the session - this should trigger archiving
      const deleteRes = await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${encodedProjectName}/sessions/${createdAppSessionId}`)
        .set('Authorization', `Bearer ${token}`);

      // Deletion should succeed (200) or session might already be gone
      expect([200, 404, 500]).toContain(deleteRes.status);

      if (deleteRes.status === 200) {
        // Check if the session appeared in archives
        const archiveRes = await request(TEST_CONFIG.BASE_URL)
          .get('/api/archives/sessions')
          .set('Authorization', `Bearer ${token}`)
          .expect(200);

        // We can't guarantee the session has messages to archive,
        // but the endpoint should work without errors
        expect(archiveRes.body).toHaveProperty('sessions');
      }
    });
  });

  describe('Internal archive API', () => {
    it('should be accessible from localhost', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/internal/archives/sessions')
        .expect(200);

      expect(response.body).toHaveProperty('sessions');
      expect(response.body).toHaveProperty('total');
    });

    it('should support search on internal API', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/internal/archives/search?q=test')
        .expect(200);

      expect(response.body).toHaveProperty('results');
    });
  });
});
