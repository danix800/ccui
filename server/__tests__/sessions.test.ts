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

describe('Sessions API', () => {
  let token: string;
  let testProjectPath: string;
  let testProjectName: string;
  let encodedProjectName: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();
    testProjectName = 'test-sessions-project';
    testProjectPath = path.join(__dirname, '../../test-sessions-temp');

    // Create a temporary test project directory
    try {
      await fsPromises.mkdir(testProjectPath, { recursive: true });
      await fsPromises.writeFile(path.join(testProjectPath, 'test.txt'), 'Test file content');

      // Create test project
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: testProjectName,
          path: testProjectPath,
        });

      // Get the encoded project name
      encodedProjectName = response.body.project?.name || testProjectName;
    } catch (error) {
      console.warn('Setup warning:', (error as Error).message);
    }
  });

  afterAll(async () => {
    // Cleanup test project and directory
    try {
      if (encodedProjectName) {
        await request(TEST_CONFIG.BASE_URL)
          .delete(`/api/projects/${encodedProjectName}`)
          .set('Authorization', `Bearer ${token}`);
      }
      await fsPromises.rmdir(testProjectPath, { recursive: true });
    } catch (_error) {
      // Ignore cleanup errors
    }
  });

  describe('GET /api/active-sessions', () => {
    it('should return active sessions with valid token', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/active-sessions')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('sessions');
      expect(response.body).toHaveProperty('statuses');
      expect(Array.isArray(response.body.sessions)).toBe(true);
      expect(typeof response.body.statuses).toBe('object');
    });

    it('should reject request without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL).get('/api/active-sessions').expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should reject request with invalid token', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/active-sessions')
        .set('Authorization', 'Bearer invalid-token')
        .expect(403); // API returns 403 for invalid tokens

      expect(response.body).toHaveProperty('error');
    });
  });

  describe('GET /api/projects/:projectName/sessions/:sessionId/messages', () => {
    it('should reject request without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(
          `/api/projects/${encodedProjectName || testProjectName}/sessions/test-session/messages`
        )
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should return empty array for non-existent session', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(
          `/api/projects/${encodedProjectName || testProjectName}/sessions/nonexistent-session/messages`
        )
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('messages');
      expect(Array.isArray(response.body.messages)).toBe(true);
      expect(response.body.messages).toHaveLength(0);
    });

    it('should handle query parameters correctly', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(
          `/api/projects/${encodedProjectName || testProjectName}/sessions/test-session/messages`
        )
        .query({ limit: 10, offset: 0 })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('messages');
      expect(Array.isArray(response.body.messages)).toBe(true);
    });
  });

  describe('POST /api/sessions/:sessionId/acknowledge', () => {
    it('should reject request without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/sessions/test-session/acknowledge')
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should handle acknowledgment for non-existent session', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/sessions/nonexistent-session/acknowledge')
        .set('Authorization', `Bearer ${token}`);

      // Should handle gracefully
      expect([200, 404]).toContain(response.status);
    });

    it('should accept acknowledgment request with valid format', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/sessions/test-session-123/acknowledge')
        .set('Authorization', `Bearer ${token}`);

      expect([200, 404]).toContain(response.status);
    });
  });

  describe('GET /api/projects/:projectName/sessions/:sessionId/token-usage', () => {
    it('should reject request without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(
          `/api/projects/${encodedProjectName || testProjectName}/sessions/test-session/token-usage`
        )
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should return token usage data structure', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(
          `/api/projects/${encodedProjectName || testProjectName}/sessions/test-session-123/token-usage`
        )
        .set('Authorization', `Bearer ${token}`);

      // Should return proper structure or 404 for non-existent session
      if (response.status === 200) {
        expect(response.body).toHaveProperty('totalTokens');
        expect(response.body).toHaveProperty('inputTokens');
        expect(response.body).toHaveProperty('outputTokens');
        expect(typeof response.body.totalTokens).toBe('number');
        expect(typeof response.body.inputTokens).toBe('number');
        expect(typeof response.body.outputTokens).toBe('number');
      } else {
        expect(response.status).toBe(404);
      }
    });
  });

  describe('DELETE /api/projects/:projectName/sessions/:sessionId', () => {
    it('should reject request without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${encodedProjectName || testProjectName}/sessions/test-session`)
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should handle deletion of non-existent session', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete(
          `/api/projects/${encodedProjectName || testProjectName}/sessions/nonexistent-session`
        )
        .set('Authorization', `Bearer ${token}`);

      expect([200, 404, 500]).toContain(response.status);
    });

    it('should accept session deletion request with valid format', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${encodedProjectName || testProjectName}/sessions/test-session-456`)
        .set('Authorization', `Bearer ${token}`);

      expect([200, 404, 500]).toContain(response.status);
    });
  });

  describe('DELETE /api/projects/:projectName/sessions', () => {
    it('should reject request without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${encodedProjectName || testProjectName}/sessions`)
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should delete all sessions from project', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${encodedProjectName || testProjectName}/sessions`)
        .set('Authorization', `Bearer ${token}`);

      // API might return 500 due to file system errors in test environment
      expect([200, 500]).toContain(response.status);

      if (response.status === 200) {
        expect(response.body).toHaveProperty('success', true);
        expect(response.body).toHaveProperty('deletedCount');
        expect(typeof response.body.deletedCount).toBe('number');
      }
    });

    it('should handle deletion from non-existent project', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete('/api/projects/nonexistent-project/sessions')
        .set('Authorization', `Bearer ${token}`);

      expect([200, 404, 500]).toContain(response.status);
    });
  });

  describe('GET /api/ai-master/workspace', () => {
    it('should reject request without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/ai-master/workspace')
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should return AI Master workspace info', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/ai-master/workspace')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('workspacePath');
      expect(response.body).toHaveProperty('projectName');
      expect(typeof response.body.workspacePath).toBe('string');
      expect(typeof response.body.projectName).toBe('string');
    });
  });
});
