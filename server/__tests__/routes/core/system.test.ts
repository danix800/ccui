import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('System routes', () => {
  describe('GET /health', () => {
    it('should return healthy status', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL).get('/health').expect(200);

      expect(res.body).toHaveProperty('status', 'ok');
      expect(res.body).toHaveProperty('timestamp');
    });
  });

  describe('GET /api/version', () => {
    it('should return version information', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL).get('/api/version').expect(200);

      expect(res.body).toHaveProperty('branch');
      expect(typeof res.body.branch).toBe('string');
    });
  });
});
