import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Internal response metrics routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/internal/response-metrics/recent', () => {
    it('should return recent metrics (empty array when no data)', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/response-metrics/recent')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('metrics');
      expect(Array.isArray(res.body.metrics)).toBe(true);
    });

    it('should accept sessionId filter', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/response-metrics/recent')
        .set('Authorization', `Bearer ${token}`)
        .query({ sessionId: 'nonexistent-session' })
        .expect(200);

      expect(res.body).toHaveProperty('metrics');
      expect(res.body.metrics).toHaveLength(0);
    });

    it('should accept model filter', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/response-metrics/recent')
        .set('Authorization', `Bearer ${token}`)
        .query({ model: 'claude-sonnet-4-6' })
        .expect(200);

      expect(res.body).toHaveProperty('metrics');
      expect(Array.isArray(res.body.metrics)).toBe(true);
    });

    it('should accept date range filters', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/response-metrics/recent')
        .set('Authorization', `Bearer ${token}`)
        .query({ from: '2026-01-01', to: '2026-12-31' })
        .expect(200);

      expect(res.body).toHaveProperty('metrics');
    });

    it('should accept limit parameter', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/response-metrics/recent')
        .set('Authorization', `Bearer ${token}`)
        .query({ limit: 5 })
        .expect(200);

      expect(res.body).toHaveProperty('metrics');
      expect(res.body.metrics.length).toBeLessThanOrEqual(5);
    });
  });

  describe('GET /api/internal/response-metrics/summary', () => {
    it('should return summary statistics', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/response-metrics/summary')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      // Summary returns aggregated data (may have default zeros when no data)
      expect(res.body).toBeDefined();
      expect(typeof res.body).toBe('object');
    });

    it('should accept sessionId filter', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/response-metrics/summary')
        .set('Authorization', `Bearer ${token}`)
        .query({ sessionId: 'test-session' })
        .expect(200);

      expect(typeof res.body).toBe('object');
    });

    it('should accept model and date filters', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/response-metrics/summary')
        .set('Authorization', `Bearer ${token}`)
        .query({ model: 'claude-sonnet-4-6', from: '2026-01-01', to: '2026-12-31' })
        .expect(200);

      expect(typeof res.body).toBe('object');
    });
  });

  describe('GET /api/internal/response-metrics/session/:sessionId', () => {
    it('should return metrics for a specific session', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/response-metrics/session/test-session-123')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('metrics');
      expect(Array.isArray(res.body.metrics)).toBe(true);
    });
  });

  describe('GET /api/internal/response-metrics/timeline', () => {
    it('should return timeline data', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/response-metrics/timeline')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('timeline');
      expect(Array.isArray(res.body.timeline)).toBe(true);
    });

    it('should accept sessionId filter', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/response-metrics/timeline')
        .set('Authorization', `Bearer ${token}`)
        .query({ sessionId: 'test-session' })
        .expect(200);

      expect(res.body).toHaveProperty('timeline');
    });

    it('should accept model and date filters', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/response-metrics/timeline')
        .set('Authorization', `Bearer ${token}`)
        .query({ model: 'claude-sonnet-4-6', from: '2026-01-01', to: '2026-12-31' })
        .expect(200);

      expect(res.body).toHaveProperty('timeline');
    });
  });
});
