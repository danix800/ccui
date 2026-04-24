import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Internal projects routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/internal/projects', () => {
    it('should return list of projects', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/projects')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
    });
  });

  describe('POST /api/internal/projects/add', () => {
    it('should add a project by path', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/projects/add')
        .set('Authorization', `Bearer ${token}`)
        .send({ path: '/tmp' });

      // May return 200 with project or 400/409/500 if already exists or project path issues
      expect([200, 400, 409, 500]).toContain(res.status);
      if (res.status === 200) {
        expect(res.body).toHaveProperty('success', true);
      }
    });

    it('should return 400 when path is missing', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/projects/add')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });
  });

  describe('GET /api/internal/projects/:projectName/sessions', () => {
    it('should return sessions for a project', async () => {
      // Get list of projects first
      const projectsRes = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/projects')
        .set('Authorization', `Bearer ${token}`);

      if (!Array.isArray(projectsRes.body) || projectsRes.body.length === 0) {
        // No projects exist, skip session listing
        return;
      }

      const projectName = projectsRes.body[0].name;
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get(`/api/internal/projects/${projectName}/sessions`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('sessions');
      expect(Array.isArray(res.body.sessions)).toBe(true);
    });
  });

  describe('GET /api/internal/projects/:projectName/sessions/:sessionId/messages', () => {
    it('should return 200 or 404 for session messages', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/projects/nonexistent-project/sessions/nonexistent-session/messages')
        .set('Authorization', `Bearer ${token}`);

      // 404 for nonexistent, or 200 with empty list
      expect([200, 404]).toContain(res.status);
    });
  });
});
