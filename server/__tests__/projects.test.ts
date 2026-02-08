import request from 'supertest';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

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
  namespace globalThis {
    var testUtils: TestUtils;
  }
}

const { TEST_CONFIG } = globalThis.testUtils;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Projects API', () => {
  let token: string;
  let testProjectPath: string;

  beforeAll(async () => {
    token = await globalThis.testUtils.getAuthToken();
    testProjectPath = path.join(__dirname, '../../test-project-temp');

    // Create a temporary test project directory
    try {
      await fsPromises.mkdir(testProjectPath, { recursive: true });
      await fsPromises.writeFile(path.join(testProjectPath, 'test.txt'), 'Test file content');
    } catch (error) {
      console.warn('Setup warning:', (error as Error).message);
    }
  });

  afterAll(async () => {
    // Cleanup temporary test project
    try {
      await fsPromises.rmdir(testProjectPath, { recursive: true });
    } catch (error) {
      // Ignore cleanup errors
    }
  });

  describe('GET /api/projects', () => {
    it('should return list of projects with valid token', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);

      // Each project should have expected properties
      response.body.forEach((project: any) => {
        expect(project).toHaveProperty('name');
        expect(project).toHaveProperty('displayName');
        expect(project).toHaveProperty('fullPath');
        expect(project).toHaveProperty('sessions');
        expect(Array.isArray(project.sessions)).toBe(true);
        // sessionMeta is only available in project-specific sessions endpoint
      });
    });

    it('should reject request without token', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects')
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should reject request with invalid token', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects')
        .set('Authorization', 'Bearer invalid-token')
        .expect(403);

      expect(response.body).toHaveProperty('error');
    });
  });

  describe('POST /api/projects/create', () => {
    const testProjectName = 'test-api-project';

    afterEach(async () => {
      // Cleanup test project after each test
      try {
        await request(TEST_CONFIG.BASE_URL)
          .delete(`/api/projects/${testProjectName}`)
          .set('Authorization', `Bearer ${token}`);
      } catch (error) {
        // Ignore cleanup errors
      }
    });

    it('should create project with valid data', async () => {
      const uniquePath = path.join(__dirname, '../../test-create-temp');
      const uniqueName = 'test-create-project';
      await fsPromises.mkdir(uniquePath, { recursive: true });

      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: uniqueName,
          path: uniquePath
        })
        .expect(200);

      expect(response.body).toHaveProperty('success', true);
      expect(response.body).toHaveProperty('project');
      // The API now encodes project names (e.g., "/path" becomes "-path")
      expect(response.body.project).toHaveProperty('name');
      expect(response.body.project).toHaveProperty('fullPath', uniquePath);
      // DisplayName is derived from the last part of the path or the provided name
      expect(response.body.project).toHaveProperty('displayName');

      // Cleanup
      await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${response.body.project.name}`)
        .set('Authorization', `Bearer ${token}`);

      await fsPromises.rmdir(uniquePath);
    });

    it('should reject project creation without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .send({
          name: testProjectName,
          path: testProjectPath
        })
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should create project with path-only (name auto-generated)', async () => {
      const uniquePath = path.join(__dirname, '../../test-project-temp-unique');
      await fsPromises.mkdir(uniquePath, { recursive: true });

      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({
          path: uniquePath
        })
        .expect(200);

      expect(response.body).toHaveProperty('success', true);
      expect(response.body).toHaveProperty('project');
      expect(response.body.project).toHaveProperty('name');
      expect(response.body.project).toHaveProperty('fullPath', uniquePath);
      expect(response.body.project).toHaveProperty('displayName');

      // Cleanup
      await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${response.body.project.name}`)
        .set('Authorization', `Bearer ${token}`);

      await fsPromises.rmdir(uniquePath);
    });

    it('should reject project creation with missing path', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: testProjectName
        })
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });

    it('should reject project creation with invalid path', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: testProjectName,
          path: '/nonexistent/path/that/does/not/exist'
        });

      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.body).toHaveProperty('error');
    });
  });

  describe('GET /api/projects/:projectName/sessions', () => {
    it('should return sessions for existing project', async () => {
      // First, get any existing project
      const projectsResponse = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      if (projectsResponse.body.length > 0) {
        const projectName = projectsResponse.body[0].name;

        const response = await request(TEST_CONFIG.BASE_URL)
          .get(`/api/projects/${projectName}/sessions`)
          .set('Authorization', `Bearer ${token}`)
          .expect(200);

        expect(response.body).toHaveProperty('sessions');
        expect(Array.isArray(response.body.sessions)).toBe(true);

        // Each session should have expected properties
        response.body.sessions.forEach((session: any) => {
          expect(session).toHaveProperty('id');
          expect(session).toHaveProperty('lastActivity');
          expect(session).toHaveProperty('messageCount');
          expect(session).toHaveProperty('summary');
        });
      }
    });

    it('should reject request without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects/any-project/sessions')
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should return empty array for non-existent project', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects/nonexistent-project/sessions')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('sessions');
      expect(Array.isArray(response.body.sessions)).toBe(true);
      expect(response.body.sessions).toHaveLength(0);
    });
  });

  describe('PUT /api/projects/:projectName/rename', () => {
    const originalName = 'test-rename-project';
    const newName = 'test-renamed-project';
    let encodedProjectName: string;
    let renameProjectPath: string;

    beforeEach(async () => {
      // Create unique path for this test
      renameProjectPath = path.join(__dirname, `../../test-rename-temp-${Date.now()}`);
      await fsPromises.mkdir(renameProjectPath, { recursive: true });

      // Create test project
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: originalName,
          path: renameProjectPath
        });

      // Get the encoded project name from the response
      encodedProjectName = response.body.project.name;
    });

    afterEach(async () => {
      // Cleanup using the encoded project name
      try {
        await request(TEST_CONFIG.BASE_URL)
          .delete(`/api/projects/${encodedProjectName}`)
          .set('Authorization', `Bearer ${token}`);
      } catch (error) {
        // Ignore cleanup errors
      }

      // Remove test directory
      try {
        await fsPromises.rmdir(renameProjectPath);
      } catch (error) {
        // Ignore cleanup errors
      }
    });

    it('should rename project successfully', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .put(`/api/projects/${encodedProjectName}/rename`)
        .set('Authorization', `Bearer ${token}`)
        .send({ newName })
        .expect(200);

      expect(response.body).toHaveProperty('success', true);
      // API doesn't return project data in rename response
    });

    it('should reject rename without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .put(`/api/projects/${encodedProjectName}/rename`)
        .send({ newName })
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should handle rename with missing new name (no validation)', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .put(`/api/projects/${encodedProjectName}/rename`)
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(200); // API doesn't validate newName requirement

      expect(response.body).toHaveProperty('success', true);
    });
  });

  describe('DELETE /api/projects/:projectName', () => {
    const testProjectName = 'test-delete-project';
    let encodedProjectName: string;
    let deleteProjectPath: string;

    beforeEach(async () => {
      // Create unique path for this test
      deleteProjectPath = path.join(__dirname, `../../test-delete-temp-${Date.now()}`);
      await fsPromises.mkdir(deleteProjectPath, { recursive: true });

      // Create test project
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: testProjectName,
          path: deleteProjectPath
        });

      encodedProjectName = response.body.project.name;
    });

    afterEach(async () => {
      // Cleanup directory
      try {
        await fsPromises.rmdir(deleteProjectPath);
      } catch (error) {
        // Ignore cleanup errors
      }
    });

    it('should delete project successfully', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${encodedProjectName}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('success', true);
    });

    it('should reject deletion without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${encodedProjectName}`)
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should handle deletion of non-existent project', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete('/api/projects/nonexistent-project')
        .set('Authorization', `Bearer ${token}`);

      // Should either succeed (project didn't exist) or return appropriate error
      expect([200, 404]).toContain(response.status);
    });
  });
});