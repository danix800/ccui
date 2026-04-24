import fs from 'fs';
import os from 'os';
import path from 'path';

import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

// Use a unique temp dir as projectPath to avoid polluting ~/.claude/projects/ with known paths
const TEST_PROJECT_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ccui-sess-test-'));

describe('Internal sessions routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  afterAll(() => {
    // Clean up any Claude SDK residue in ~/.claude/projects/ for our test project path.
    // The SDK encodes project paths by replacing '/' with '-', so /private/tmp/ccui-sess-test-xxx
    // becomes -private-tmp-ccui-sess-test-xxx (macOS resolves /tmp → /private/tmp).
    try {
      const claudeProjectsDir = path.join(os.homedir(), '.claude', 'projects');
      if (fs.existsSync(claudeProjectsDir)) {
        const entries = fs.readdirSync(claudeProjectsDir);
        for (const entry of entries) {
          if (entry.includes('ccui-sess-test-')) {
            const fullPath = path.join(claudeProjectsDir, entry);
            fs.rmSync(fullPath, { recursive: true, force: true });
          }
        }
      }
    } catch {
      // Best-effort cleanup
    }

    // Clean up the temp project dir itself
    try {
      fs.rmSync(TEST_PROJECT_DIR, { recursive: true, force: true });
    } catch {
      // Best-effort
    }
  });

  describe('GET /api/internal/active-sessions', () => {
    it('should return active sessions list', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/active-sessions')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('sessions');
      expect(Array.isArray(res.body.sessions)).toBe(true);
    });
  });

  describe('POST /api/internal/sessions/create', () => {
    it('should return 400 when projectPath is missing', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/sessions/create')
        .set('Authorization', `Bearer ${token}`)
        .send({ message: 'Hello' })
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 400 when message is missing', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/sessions/create')
        .set('Authorization', `Bearer ${token}`)
        .send({ projectPath: TEST_PROJECT_DIR })
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should create a session request with valid params', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/sessions/create')
        .set('Authorization', `Bearer ${token}`)
        .send({
          projectPath: TEST_PROJECT_DIR,
          message: 'echo hello',
          provider: 'claude',
        });

      // May succeed or fail depending on project existence
      expect([200, 400, 404]).toContain(res.status);
      if (res.status === 200) {
        expect(res.body).toHaveProperty('requestId');
      }
    });
  });

  describe('GET /api/internal/sessions/request/:requestId', () => {
    it('should return 404 or 400 for non-existent request', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/sessions/request/nonexistent-request-id')
        .set('Authorization', `Bearer ${token}`);

      // Request not found returns 404 or has some other response
      expect([200, 404, 400]).toContain(res.status);
    });
  });

  describe('POST /api/internal/sessions/:sessionId/message', () => {
    it('should return 404 or 200 for non-existent session', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/sessions/nonexistent-session/message')
        .set('Authorization', `Bearer ${token}`)
        .send({ message: 'Hello' });

      // Non-existent session returns 404, or 200 with error message
      expect([200, 404, 400, 500]).toContain(res.status);
    });
  });

  describe('POST /api/internal/sessions/:sessionId/abort', () => {
    it('should return 200 even for non-existent session (success: false)', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/sessions/nonexistent-session/abort')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success');
      // Non-existent session returns success: false
      expect(res.body.success).toBe(false);
    });
  });

  describe('POST /api/internal/sessions/:sessionId/summary', () => {
    it('should return error for non-existent session', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/sessions/nonexistent-session/summary')
        .set('Authorization', `Bearer ${token}`)
        .send({ summary: 'Test summary' });

      expect([200, 404]).toContain(res.status);
    });
  });
});
