import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import request from 'supertest';

const { promises: fsPromises } = fs;

interface TestConfig {
  BASE_URL: string;
  WS_URL: string;
  TEST_USER: {
    username: string;
    password: string;
  };
  TEST_TIMEOUT: number;
}

interface TestUtils {
  TEST_CONFIG: TestConfig;
  getAuthToken: () => Promise<string>;
  authenticatedRequest: (method: string, path: string, app?: any) => any;
  createWebSocketConnection: (token: string) => any;
  waitForWebSocketMessage: (ws: any, timeout?: number) => Promise<any>;
  cleanupTestResources: () => Promise<void>;
  testProject: {
    path: string;
    name: string;
  };
  testFile: {
    path: string;
    content: string;
  };
}

declare global {
  interface GlobalThis {
    testUtils: TestUtils;
  }
}

const { TEST_CONFIG } = (globalThis as any).testUtils;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Project Service (via API)', () => {
  let token: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();
  });

  // ─── Project Listing ──────────────────────────────────────────────

  describe('GET /api/projects', () => {
    it('should return an array of projects', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);
    });

    it('should include required properties on each project', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      response.body.forEach((project: any) => {
        expect(project).toHaveProperty('name');
        expect(project).toHaveProperty('displayName');
        expect(project).toHaveProperty('path');
        expect(project).toHaveProperty('sessions');
        expect(Array.isArray(project.sessions)).toBe(true);
      });
    });

    it('should reject without authentication', async () => {
      await request(TEST_CONFIG.BASE_URL).get('/api/projects').expect(401);
    });

    it('should reject with invalid token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects')
        .set('Authorization', 'Bearer invalid-token-xyz')
        .expect(403);
    });
  });

  // ─── Project Creation ─────────────────────────────────────────────

  describe('POST /api/projects/create', () => {
    let createdProjectName: string | null = null;
    let createdProjectPath: string | null = null;

    afterEach(async () => {
      // Cleanup created project
      if (createdProjectName) {
        try {
          await request(TEST_CONFIG.BASE_URL)
            .delete(`/api/projects/${createdProjectName}?force=true`)
            .set('Authorization', `Bearer ${token}`);
        } catch (_error) {
          // Ignore cleanup errors
        }
        createdProjectName = null;
      }
      if (createdProjectPath) {
        try {
          await fsPromises.rm(createdProjectPath, { recursive: true, force: true });
        } catch (_error) {
          // Ignore cleanup errors
        }
        createdProjectPath = null;
      }
    });

    it('should create a project with valid path', async () => {
      createdProjectPath = path.join(__dirname, `../../../test-proj-create-${Date.now()}`);
      await fsPromises.mkdir(createdProjectPath, { recursive: true });

      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({ path: createdProjectPath })
        .expect(200);

      expect(response.body).toHaveProperty('success', true);
      expect(response.body).toHaveProperty('project');
      expect(response.body.project).toHaveProperty('name');
      expect(response.body.project).toHaveProperty('fullPath', createdProjectPath);
      createdProjectName = response.body.project.name;
    });

    it('should reject creation without path', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'no-path-project' })
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });

    it('should reject creation with non-existent path', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({ path: '/nonexistent/path/that/does/not/exist' });

      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.body).toHaveProperty('error');
    });

    it('should reject without authentication', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .send({ path: '/tmp/any-path' })
        .expect(401);
    });

    it('should auto-generate project name from path', async () => {
      createdProjectPath = path.join(__dirname, `../../../test-proj-autoname-${Date.now()}`);
      await fsPromises.mkdir(createdProjectPath, { recursive: true });

      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({ path: createdProjectPath })
        .expect(200);

      expect(response.body.project).toHaveProperty('name');
      expect(response.body.project).toHaveProperty('displayName');
      expect(response.body.project.name.length).toBeGreaterThan(0);
      createdProjectName = response.body.project.name;
    });
  });

  // ─── Project Deletion ─────────────────────────────────────────────

  describe('DELETE /api/projects/:projectName', () => {
    let deleteProjectPath: string;
    let deleteProjectName: string;

    beforeEach(async () => {
      deleteProjectPath = path.join(__dirname, `../../../test-proj-del-${Date.now()}`);
      await fsPromises.mkdir(deleteProjectPath, { recursive: true });

      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({ path: deleteProjectPath });

      deleteProjectName = response.body.project.name;
    });

    afterEach(async () => {
      try {
        await fsPromises.rm(deleteProjectPath, { recursive: true, force: true });
      } catch (_error) {
        // Ignore cleanup errors
      }
    });

    it('should delete a project successfully', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${deleteProjectName}?force=true`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('success', true);
    });

    it('should handle deletion of non-existent project', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete('/api/projects/nonexistent-project-xyz?force=true')
        .set('Authorization', `Bearer ${token}`);

      expect([200, 404]).toContain(response.status);
    });

    it('should reject deletion without authentication', async () => {
      await request(TEST_CONFIG.BASE_URL).delete(`/api/projects/${deleteProjectName}`).expect(401);
    });

    it('should verify project is gone after deletion', async () => {
      // Delete the project
      await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${deleteProjectName}?force=true`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      // Verify sessions endpoint returns empty for the deleted project
      const sessionsResponse = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${deleteProjectName}/sessions`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(sessionsResponse.body.sessions).toHaveLength(0);
    });
  });

  // ─── Project Rename ───────────────────────────────────────────────

  describe('PUT /api/projects/:projectName/rename', () => {
    let renameProjectPath: string;
    let renameProjectName: string;

    beforeEach(async () => {
      renameProjectPath = path.join(__dirname, `../../../test-proj-rename-${Date.now()}`);
      await fsPromises.mkdir(renameProjectPath, { recursive: true });

      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({ path: renameProjectPath });

      renameProjectName = response.body.project.name;
    });

    afterEach(async () => {
      try {
        await request(TEST_CONFIG.BASE_URL)
          .delete(`/api/projects/${renameProjectName}?force=true`)
          .set('Authorization', `Bearer ${token}`);
      } catch (_error) {
        // Ignore cleanup errors
      }
      try {
        await fsPromises.rm(renameProjectPath, { recursive: true, force: true });
      } catch (_error) {
        // Ignore cleanup errors
      }
    });

    it('should rename a project successfully', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .put(`/api/projects/${renameProjectName}/rename`)
        .set('Authorization', `Bearer ${token}`)
        .send({ displayName: 'New Display Name' })
        .expect(200);

      expect(response.body).toHaveProperty('success', true);
    });

    it('should reject rename without displayName', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .put(`/api/projects/${renameProjectName}/rename`)
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);
    });

    it('should reject rename without authentication', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .put(`/api/projects/${renameProjectName}/rename`)
        .send({ displayName: 'New Name' })
        .expect(401);
    });
  });

  // ─── Project Sessions ─────────────────────────────────────────────

  describe('GET /api/projects/:projectName/sessions', () => {
    let sessProjectPath: string;
    let sessProjectName: string;

    beforeAll(async () => {
      sessProjectPath = path.join(__dirname, `../../../test-proj-sess-${Date.now()}`);
      await fsPromises.mkdir(sessProjectPath, { recursive: true });

      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({ path: sessProjectPath });

      sessProjectName = response.body.project.name;
    });

    afterAll(async () => {
      try {
        await request(TEST_CONFIG.BASE_URL)
          .delete(`/api/projects/${sessProjectName}?force=true`)
          .set('Authorization', `Bearer ${token}`);
      } catch (_error) {
        // Ignore cleanup errors
      }
      try {
        await fsPromises.rm(sessProjectPath, { recursive: true, force: true });
      } catch (_error) {
        // Ignore cleanup errors
      }
    });

    it('should return sessions with pagination metadata', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${sessProjectName}/sessions`)
        .query({ limit: '10', offset: '0' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('sessions');
      expect(response.body).toHaveProperty('hasMore');
      expect(response.body).toHaveProperty('total');
      expect(typeof response.body.hasMore).toBe('boolean');
      expect(typeof response.body.total).toBe('number');
    });

    it('should return empty sessions for freshly created project', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${sessProjectName}/sessions`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body.sessions).toHaveLength(0);
      expect(response.body.total).toBe(0);
    });

    it('should handle large offset gracefully', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${sessProjectName}/sessions`)
        .query({ limit: '10', offset: '9999' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body.sessions).toHaveLength(0);
    });
  });

  // ─── Path Normalization Edge Cases ────────────────────────────────

  describe('Path normalization edge cases', () => {
    it('should handle projectPath query parameter for path-based lookups', async () => {
      // The API supports ?projectPath= as an alternative to encoded project names
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects/placeholder/sessions')
        .query({ projectPath: '/tmp/nonexistent-test-path' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('sessions');
      expect(response.body.sessions).toHaveLength(0);
    });
  });
});
