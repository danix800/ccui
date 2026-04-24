import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Archive routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/archives/sessions', () => {
    it('should return list of archived sessions', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/archives/sessions')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('sessions');
      expect(Array.isArray(res.body.sessions)).toBe(true);
      expect(res.body).toHaveProperty('total');
    });

    it('should accept pagination params', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/archives/sessions')
        .set('Authorization', `Bearer ${token}`)
        .query({ limit: 5, offset: 0 })
        .expect(200);

      expect(res.body).toHaveProperty('sessions');
    });

    it('should accept project_path filter', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/archives/sessions')
        .set('Authorization', `Bearer ${token}`)
        .query({ project_path: '/tmp/test' })
        .expect(200);

      expect(res.body).toHaveProperty('sessions');
    });
  });

  describe('GET /api/archives/sessions/:sessionId', () => {
    it('should return 404 for non-existent archived session', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/archives/sessions/truly-nonexistent-archive-session-9f8e7d6c')
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    });
  });

  describe('GET /api/archives/search', () => {
    it('should search archives with query', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/archives/search')
        .set('Authorization', `Bearer ${token}`)
        .query({ q: 'test message' })
        .expect(200);

      expect(res.body).toHaveProperty('results');
      expect(Array.isArray(res.body.results)).toBe(true);
    });

    it('should return 400 when query is missing', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/archives/search')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });
  });

  describe('DELETE /api/archives/sessions/:sessionId', () => {
    it('should return 404 for non-existent archived session', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete('/api/archives/sessions/truly-nonexistent-archive-session-9f8e7d6c')
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    });
  });
});
