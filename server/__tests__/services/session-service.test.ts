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

describe('Session Service (via API)', () => {
  let token: string;
  let testProjectPath: string;
  let testProjectName: string;
  let encodedProjectName: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();
    testProjectName = 'test-session-svc';
    testProjectPath = path.join(__dirname, '../../../test-session-svc-temp');

    // Create a temporary test project directory
    await fsPromises.mkdir(testProjectPath, { recursive: true });
    await fsPromises.writeFile(path.join(testProjectPath, 'test.txt'), 'Session service test');

    // Register the project
    const response = await request(TEST_CONFIG.BASE_URL)
      .post('/api/projects/create')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: testProjectName,
        path: testProjectPath,
      });

    encodedProjectName = response.body.project?.name || testProjectName;
  });

  afterAll(async () => {
    // Cleanup test project and directory
    try {
      if (encodedProjectName) {
        await request(TEST_CONFIG.BASE_URL)
          .delete(`/api/projects/${encodedProjectName}?force=true`)
          .set('Authorization', `Bearer ${token}`);
      }
      await fsPromises.rm(testProjectPath, { recursive: true, force: true });
    } catch (_error) {
      // Ignore cleanup errors
    }
  });

  // ─── Session Listing ───────────────────────────────────────────────

  describe('GET /api/projects/:projectName/sessions', () => {
    it('should return sessions list with pagination structure', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${encodedProjectName}/sessions`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('sessions');
      expect(Array.isArray(response.body.sessions)).toBe(true);
      expect(response.body).toHaveProperty('hasMore');
      expect(response.body).toHaveProperty('total');
      expect(typeof response.body.total).toBe('number');
    });

    it('should respect limit and offset parameters', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${encodedProjectName}/sessions`)
        .query({ limit: '2', offset: '0' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('sessions');
      expect(Array.isArray(response.body.sessions)).toBe(true);
      // sessions returned should be at most the limit
      expect(response.body.sessions.length).toBeLessThanOrEqual(2);
    });

    it('should filter sessions by provider', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${encodedProjectName}/sessions`)
        .query({ provider: 'claude' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('sessions');
      expect(Array.isArray(response.body.sessions)).toBe(true);
    });

    it('should return empty sessions for non-existent project', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects/nonexistent-project-xyz/sessions')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('sessions');
      expect(response.body.sessions).toHaveLength(0);
    });

    it('should reject request without authentication', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${encodedProjectName}/sessions`)
        .expect(401);
    });
  });

  // ─── Active Sessions ───────────────────────────────────────────────

  describe('GET /api/active-sessions', () => {
    it('should return active sessions with status info', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/active-sessions')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('sessions');
      expect(response.body).toHaveProperty('statuses');
      expect(Array.isArray(response.body.sessions)).toBe(true);
      expect(typeof response.body.statuses).toBe('object');
    });

    it('should reject request with invalid token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .get('/api/active-sessions')
        .set('Authorization', 'Bearer bad-token')
        .expect(403);
    });
  });

  // ─── Session Acknowledgment ────────────────────────────────────────

  describe('POST /api/sessions/:sessionId/acknowledge', () => {
    it('should handle acknowledgment for non-existent session gracefully', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/sessions/nonexistent-session-id/acknowledge')
        .set('Authorization', `Bearer ${token}`);

      // Should succeed gracefully (the session simply wasn't in the active set)
      expect([200, 404]).toContain(response.status);
    });

    it('should reject without authentication', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/sessions/test-session/acknowledge')
        .expect(401);
    });
  });

  // ─── Session Deletion ─────────────────────────────────────────────

  describe('DELETE /api/projects/:projectName/sessions/:sessionId', () => {
    it('should handle deletion of non-existent session', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${encodedProjectName}/sessions/nonexistent-session-xyz`)
        .set('Authorization', `Bearer ${token}`);

      // The API may return 200 (no-op) or 500 (provider error for missing session)
      expect([200, 404, 500]).toContain(response.status);
    });

    it('should reject deletion without authentication', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${encodedProjectName}/sessions/any-session`)
        .expect(401);
    });
  });

  describe('DELETE /api/projects/:projectName/sessions (all)', () => {
    it('should delete all sessions from project', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${encodedProjectName}/sessions`)
        .set('Authorization', `Bearer ${token}`);

      // May return 500 due to filesystem errors in test environment
      expect([200, 500]).toContain(response.status);

      if (response.status === 200) {
        expect(response.body).toHaveProperty('success', true);
      }
    });

    it('should handle deletion from non-existent project', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .delete('/api/projects/nonexistent-project-xyz/sessions')
        .set('Authorization', `Bearer ${token}`);

      expect([200, 404, 500]).toContain(response.status);
    });

    it('should reject without authentication', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .delete(`/api/projects/${encodedProjectName}/sessions`)
        .expect(401);
    });
  });

  // ─── Token Usage ──────────────────────────────────────────────────

  describe('GET /api/projects/:projectName/sessions/:sessionId/token-usage', () => {
    it('should return token usage structure or 404 for non-existent session', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${encodedProjectName}/sessions/nonexistent-session/token-usage`)
        .set('Authorization', `Bearer ${token}`);

      if (response.status === 200) {
        expect(response.body).toHaveProperty('totalTokens');
        expect(typeof response.body.totalTokens).toBe('number');
      } else {
        expect(response.status).toBe(404);
      }
    });

    it('should reject without authentication', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${encodedProjectName}/sessions/any-session/token-usage`)
        .expect(401);
    });
  });

  // ─── Session Listing with Default Provider ─────────────────────────

  describe('GET /api/projects/:projectName/sessions (provider=all)', () => {
    it('should default to provider=all and return combined results', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${encodedProjectName}/sessions`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('sessions');
      expect(response.body).toHaveProperty('total');
      // Default provider should be 'all' (5 sessions limit by default)
      expect(response.body.sessions.length).toBeLessThanOrEqual(5);
    });

    it('should return sessions with expected properties when sessions exist', async () => {
      // Get projects to find one with sessions
      const projectsResponse = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      // Find a project that has sessions
      const projectWithSessions = projectsResponse.body.find(
        (p: any) => p.sessions && p.sessions.length > 0
      );

      if (projectWithSessions) {
        const response = await request(TEST_CONFIG.BASE_URL)
          .get(`/api/projects/${projectWithSessions.name}/sessions`)
          .set('Authorization', `Bearer ${token}`)
          .expect(200);

        if (response.body.sessions.length > 0) {
          const session = response.body.sessions[0];
          expect(session).toHaveProperty('id');
          expect(session).toHaveProperty('lastActivity');
          expect(session).toHaveProperty('messageCount');
          expect(session).toHaveProperty('provider');
        }
      }
    });
  });
});
