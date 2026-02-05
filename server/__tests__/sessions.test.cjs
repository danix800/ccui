import request from 'supertest';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
const { promises: fsPromises } = fs;
const { TEST_CONFIG } = global.testUtils;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Sessions API', () => {
  let token;
  let testProjectPath;
  let testProjectName;

  beforeAll(async () => {
    token = await global.testUtils.getAuthToken();
    testProjectName = 'test-sessions-project';
    testProjectPath = path.join(__dirname, '../../test-sessions-temp');

    // Create a temporary test project directory
    try {
      await fsPromises.mkdir(testProjectPath, { recursive: true });
      await fsPromises.writeFile(path.join(testProjectPath, 'test.txt'), 'Test file content');

      // Create test project
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/projects/create')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: testProjectName,
          path: testProjectPath
        });
    } catch (error) {
      console.warn('Setup warning:', error.message);
    }
  });

  afterAll(async () => {
    // Cleanup test project and directory
    try {
      await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${testProjectName}`)
        .set('Authorization', `Bearer ${token}`);
      await fsPromises.rmdir(testProjectPath, { recursive: true });
    } catch (error) {
      // Ignore cleanup errors
    }
  });

  describe('GET /api/active-sessions', () => {
    it('should return active sessions with valid token', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/active-sessions')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('claude');
      expect(response.body).toHaveProperty('cursor');
      expect(response.body).toHaveProperty('codex');
      expect(Array.isArray(response.body.claude)).toBe(true);
      expect(Array.isArray(response.body.cursor)).toBe(true);
      expect(Array.isArray(response.body.codex)).toBe(true);
    });

    it('should reject request without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/active-sessions')
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should reject request with invalid token', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/active-sessions')
        .set('Authorization', 'Bearer invalid-token')
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });
  });

  describe('GET /api/projects/:projectName/sessions/:sessionId/messages', () => {
    it('should reject request without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/sessions/test-session/messages`)
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should return empty array for non-existent session', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/sessions/nonexistent-session/messages`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body).toHaveLength(0);
    });

    it('should handle query parameters correctly', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/sessions/test-session/messages`)
        .query({ limit: 10, offset: 0 })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);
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
        .get(`/api/projects/${testProjectName}/sessions/test-session/token-usage`)
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should return token usage data structure', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${testProjectName}/sessions/test-session-123/token-usage`)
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
        .delete(`/api/projects/${testProjectName}/sessions/test-session`)
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should handle deletion of non-existent session', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${testProjectName}/sessions/nonexistent-session`)
        .set('Authorization', `Bearer ${token}`);

      expect([200, 404]).toContain(response.status);
    });

    it('should accept session deletion request with valid format', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${testProjectName}/sessions/test-session-456`)
        .set('Authorization', `Bearer ${token}`);

      expect([200, 404]).toContain(response.status);
    });
  });

  describe('DELETE /api/projects/:projectName/sessions', () => {
    it('should reject request without authentication', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${testProjectName}/sessions`)
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should delete all sessions from project', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${testProjectName}/sessions`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('success', true);
      expect(response.body).toHaveProperty('deletedCount');
      expect(typeof response.body.deletedCount).toBe('number');
    });

    it('should handle deletion from non-existent project', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete('/api/projects/nonexistent-project/sessions')
        .set('Authorization', `Bearer ${token}`);

      expect([200, 404]).toContain(response.status);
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

      expect(response.body).toHaveProperty('workspace');
      expect(response.body).toHaveProperty('isConfigured');
      expect(typeof response.body.isConfigured).toBe('boolean');
    });
  });
});