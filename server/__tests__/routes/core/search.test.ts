import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Search routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/search', () => {
    it('should return search results for a query', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/search')
        .set('Authorization', `Bearer ${token}`)
        .query({ q: 'test' })
        .expect(200);

      expect(res.body).toHaveProperty('results');
      expect(Array.isArray(res.body.results)).toBe(true);
    });

    it('should handle empty query gracefully', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/search')
        .set('Authorization', `Bearer ${token}`)
        .query({ q: '' });

      expect([200, 400]).toContain(res.status);
    });

    it('should accept limit and offset params', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/search')
        .set('Authorization', `Bearer ${token}`)
        .query({ q: 'hello', limit: 5, offset: 0 })
        .expect(200);

      expect(res.body).toHaveProperty('results');
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/search')
        .query({ q: 'test' })
        .expect(401);
    });
  });

  describe('GET /api/search/stats', () => {
    it('should return indexing statistics', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/search/stats')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toBeDefined();
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).get('/api/search/stats').expect(401);
    });
  });

  describe('POST /api/search/reindex', () => {
    it('should initiate reindexing', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/search/reindex')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toBeDefined();
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).post('/api/search/reindex').expect(401);
    });
  });

  describe('GET /api/search/suggestions', () => {
    it('should return suggestions for a query', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/search/suggestions')
        .set('Authorization', `Bearer ${token}`)
        .query({ q: 'te' })
        .expect(200);

      expect(res.body).toHaveProperty('suggestions');
      expect(Array.isArray(res.body.suggestions)).toBe(true);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/search/suggestions')
        .query({ q: 'te' })
        .expect(401);
    });
  });
});
