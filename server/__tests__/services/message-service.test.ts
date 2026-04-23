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

describe('Message Service (via API)', () => {
  let token: string;
  let testProjectPath: string;
  let encodedProjectName: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();
    testProjectPath = path.join(__dirname, `../../../test-msg-svc-temp-${Date.now()}`);

    // Create a temporary test project directory
    await fsPromises.mkdir(testProjectPath, { recursive: true });
    await fsPromises.writeFile(path.join(testProjectPath, 'test.txt'), 'Message service test');

    // Register the project
    const response = await request(TEST_CONFIG.BASE_URL)
      .post('/api/projects/create')
      .set('Authorization', `Bearer ${token}`)
      .send({ path: testProjectPath });

    encodedProjectName = response.body.project?.name;
  });

  afterAll(async () => {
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

  // ─── Message Retrieval ────────────────────────────────────────────

  describe('GET /api/projects/:projectName/sessions/:sessionId/messages', () => {
    it('should return messages structure for a session', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${encodedProjectName}/sessions/test-session-001/messages`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('messages');
      expect(Array.isArray(response.body.messages)).toBe(true);
    });

    it('should return empty messages array for non-existent session', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${encodedProjectName}/sessions/nonexistent-session-xyz/messages`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('messages');
      expect(Array.isArray(response.body.messages)).toBe(true);
      expect(response.body.messages).toHaveLength(0);
    });

    it('should reject without authentication', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${encodedProjectName}/sessions/any-session/messages`)
        .expect(401);
    });

    it('should reject with invalid token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${encodedProjectName}/sessions/any-session/messages`)
        .set('Authorization', 'Bearer invalid-token-xyz')
        .expect(403);
    });
  });

  // ─── Pagination with limit/offset ─────────────────────────────────

  describe('Message pagination (limit/offset)', () => {
    it('should accept limit query parameter', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${encodedProjectName}/sessions/test-session/messages`)
        .query({ limit: '5' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('messages');
      expect(Array.isArray(response.body.messages)).toBe(true);
      // Messages returned should be at most the limit
      expect(response.body.messages.length).toBeLessThanOrEqual(5);
    });

    it('should accept offset query parameter', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${encodedProjectName}/sessions/test-session/messages`)
        .query({ limit: '10', offset: '0' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('messages');
      expect(Array.isArray(response.body.messages)).toBe(true);
    });

    it('should return empty messages for large offset', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${encodedProjectName}/sessions/test-session/messages`)
        .query({ limit: '10', offset: '99999' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('messages');
      expect(response.body.messages).toHaveLength(0);
    });

    it('should handle zero limit gracefully', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get(`/api/projects/${encodedProjectName}/sessions/test-session/messages`)
        .query({ limit: '0' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('messages');
      expect(Array.isArray(response.body.messages)).toBe(true);
    });
  });

  // ─── Messages for Different Projects ──────────────────────────────

  describe('Messages across different projects', () => {
    it('should return empty messages for non-existent project', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects/nonexistent-project-xyz/sessions/any-session/messages')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('messages');
      expect(response.body.messages).toHaveLength(0);
    });
  });

  // ─── Messages with projectPath query param ────────────────────────

  describe('Messages with projectPath query parameter', () => {
    it('should resolve project from projectPath query', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects/placeholder/sessions/test-session/messages')
        .query({ projectPath: testProjectPath })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('messages');
      expect(Array.isArray(response.body.messages)).toBe(true);
    });
  });

  // ─── Messages with Real Sessions ──────────────────────────────────

  describe('Messages for real sessions (if any exist)', () => {
    it('should return well-formed message DTOs when messages exist', async () => {
      // Get all projects to find one with sessions
      const projectsResponse = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      // Find a project with sessions
      const projectWithSessions = projectsResponse.body.find(
        (p: any) => p.sessions && p.sessions.length > 0
      );

      if (projectWithSessions && projectWithSessions.sessions.length > 0) {
        const sessionId = projectWithSessions.sessions[0].id;
        const projectName = projectWithSessions.name;

        const response = await request(TEST_CONFIG.BASE_URL)
          .get(`/api/projects/${projectName}/sessions/${sessionId}/messages`)
          .query({ limit: '5' })
          .set('Authorization', `Bearer ${token}`)
          .expect(200);

        expect(response.body).toHaveProperty('messages');

        if (response.body.messages.length > 0) {
          const msg = response.body.messages[0];
          // Messages should have at least an id or message property
          const hasStructure =
            msg.id !== undefined || msg.message !== undefined || msg.type !== undefined;
          expect(hasStructure).toBe(true);
        }
      }
    });
  });

  // ─── Search Messages ──────────────────────────────────────────────

  describe('GET /api/search', () => {
    it('should search messages with query', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/search')
        .query({ q: 'test', limit: '5' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('results');
      expect(Array.isArray(response.body.results)).toBe(true);
      expect(response.body).toHaveProperty('total');
      expect(typeof response.body.total).toBe('number');
    });

    it('should return empty results for non-matching query', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/search')
        .query({ q: 'zzz_nonexistent_query_xyz_12345', limit: '5' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('results');
      expect(response.body.results).toHaveLength(0);
    });

    it('should reject search without query parameter', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/search')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });

    it('should reject search without authentication', async () => {
      await request(TEST_CONFIG.BASE_URL).get('/api/search').query({ q: 'test' }).expect(401);
    });
  });
});
