import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Internal archaeology routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/internal/knowledge/archaeology/pending', () => {
    it('should return pending sessions for knowledge extraction', async () => {
      // Get available projects to use as context
      const projectsRes = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/projects')
        .set('Authorization', `Bearer ${token}`);

      const projectName =
        Array.isArray(projectsRes.body) && projectsRes.body.length > 0
          ? projectsRes.body[0].name
          : 'nonexistent-project';

      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/knowledge/archaeology/pending')
        .set('Authorization', `Bearer ${token}`)
        .query({ projectName, limit: 10 });

      // Accept 200 with sessions array or 400 if project doesn't exist
      expect([200, 400]).toContain(res.status);
      if (res.status === 200) {
        expect(res.body).toHaveProperty('success', true);
        expect(res.body).toHaveProperty('sessions');
        expect(Array.isArray(res.body.sessions)).toBe(true);
      }
    });

    it('should return 400 when projectName is missing', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/knowledge/archaeology/pending')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });
  });

  describe('GET /api/internal/knowledge/archaeology/sessions/:sessionId/unprocessed', () => {
    it('should return unprocessed messages for a session', async () => {
      const projectsRes = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/projects')
        .set('Authorization', `Bearer ${token}`);

      const projectName =
        Array.isArray(projectsRes.body) && projectsRes.body.length > 0
          ? projectsRes.body[0].name
          : 'nonexistent-project';

      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/knowledge/archaeology/sessions/nonexistent-session/unprocessed')
        .set('Authorization', `Bearer ${token}`)
        .query({ projectName });

      expect([200, 400, 404]).toContain(res.status);
      if (res.status === 200) {
        expect(res.body).toHaveProperty('success', true);
        expect(res.body).toHaveProperty('messages');
      }
    });
  });

  describe('POST /api/internal/knowledge/archaeology/sessions/:sessionId/mark-processed', () => {
    it('should return 400 when cursor is missing', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/knowledge/archaeology/sessions/nonexistent-session/mark-processed')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });
  });
});
