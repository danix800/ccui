import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Internal token usage routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/internal/token-usage/summary', () => {
    it('should return token usage summary', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/token-usage/summary')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('totalTokens');
      expect(res.body).toHaveProperty('totalCostUsd');
      expect(res.body).toHaveProperty('byModel');
    });

    it('should accept projectPath filter', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/token-usage/summary')
        .set('Authorization', `Bearer ${token}`)
        .query({ projectPath: '/tmp/test' })
        .expect(200);

      expect(res.body).toHaveProperty('totalTokens');
    });
  });

  describe('GET /api/internal/token-usage/history', () => {
    it('should return token usage history', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/token-usage/history')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      // Response has 'timeline' not 'history' based on actual API
      expect(res.body).toHaveProperty('totalTokens');
      expect(typeof res.body).toBe('object');
    });

    it('should accept groupBy parameter', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/token-usage/history')
        .set('Authorization', `Bearer ${token}`)
        .query({ groupBy: 'month' })
        .expect(200);

      expect(res.body).toHaveProperty('totalTokens');
    });

    it('should accept date range filters', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/token-usage/history')
        .set('Authorization', `Bearer ${token}`)
        .query({ from: '2024-01-01', to: '2024-12-31' })
        .expect(200);

      expect(res.body).toHaveProperty('totalTokens');
    });
  });
});
