import request from 'supertest';

const { TEST_CONFIG } = (globalThis as any).testUtils;

describe('MCP config routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();
  });

  describe('GET /api/mcp/config/read', () => {
    it('should return MCP config or error', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/mcp/config/read')
        .set('Authorization', `Bearer ${token}`);

      // May succeed or fail depending on claude CLI availability
      expect([200, 500]).toContain(res.status);
      if (res.status === 200) {
        expect(typeof res.body).toBe('object');
      } else {
        expect(res.body).toHaveProperty('error');
      }
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL).get('/api/mcp/config/read').expect(401);
    });
  });
});
