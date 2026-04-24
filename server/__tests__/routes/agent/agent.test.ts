import request from 'supertest';

const { TEST_CONFIG } = (globalThis as any).testUtils;

describe('Agent routes', () => {
  describe('POST /api/agent', () => {
    it('should return 401 without API key', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/agent')
        .send({ message: 'Hello', projectPath: '/tmp/test' })
        .expect(401);
    });

    it('should return 401 with invalid API key', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/agent')
        .set('x-api-key', 'invalid-key-that-does-not-exist')
        .send({ message: 'Hello', projectPath: '/tmp/test' })
        .expect(401);
    });

    it('should not accept bearer tokens (agent uses API key auth)', async () => {
      // Get a bearer token first
      const token = await (globalThis as any).testUtils.getAuthToken();

      // The /api/agent endpoint uses x-api-key NOT bearer token auth
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/agent')
        .set('Authorization', `Bearer ${token}`)
        .send({ message: 'Hello', projectPath: '/tmp/test' });

      // Should be 401 since it requires API key not bearer token
      expect(res.status).toBe(401);
    });
  });
});
