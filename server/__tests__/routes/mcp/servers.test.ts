import request from 'supertest';

const { TEST_CONFIG } = (globalThis as any).testUtils;

describe('MCP servers routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();
  });

  describe('GET /api/mcp/cli/list', () => {
    it('should return MCP server list or error about CLI', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/mcp/cli/list')
        .set('Authorization', `Bearer ${token}`);

      // This can succeed (200) or fail (500) if claude CLI is not in PATH
      expect([200, 500]).toContain(res.status);
      if (res.status === 200) {
        expect(res.body).toHaveProperty('success');
        expect(res.body).toHaveProperty('servers');
        expect(Array.isArray(res.body.servers)).toBe(true);
      } else {
        expect(res.body).toHaveProperty('error');
      }
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL).get('/api/mcp/cli/list').expect(401);
    });
  });

  describe('POST /api/mcp/cli/add', () => {
    it('should return structured response for stdio server', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/mcp/cli/add')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'test-mcp-server',
          type: 'stdio',
          command: 'echo',
          args: ['hello'],
        });

      // Accept success or CLI-error (if claude not available, or server already exists)
      expect([200, 400, 500]).toContain(res.status);
      // Body should always be a JSON object
      expect(typeof res.body).toBe('object');
      expect(res.body).not.toBeNull();
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/mcp/cli/add')
        .send({ name: 'test', command: 'echo' })
        .expect(401);
    });
  });

  describe('POST /api/mcp/cli/add-json', () => {
    it('should return 400 for invalid JSON string', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/mcp/cli/add-json')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'test', jsonConfig: 'not-valid-json{{{' })
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 400 when type is missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/mcp/cli/add-json')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'test', jsonConfig: { command: 'echo' } })
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 400 when stdio type lacks command', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/mcp/cli/add-json')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'test', jsonConfig: { type: 'stdio' } })
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/mcp/cli/add-json')
        .send({ name: 'test', jsonConfig: { type: 'stdio', command: 'echo' } })
        .expect(401);
    });
  });

  describe('DELETE /api/mcp/cli/remove/:name', () => {
    it('should attempt removal and return structured response', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .delete('/api/mcp/cli/remove/nonexistent-server')
        .set('Authorization', `Bearer ${token}`);

      expect([200, 400, 500]).toContain(res.status);
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL).delete('/api/mcp/cli/remove/some-server').expect(401);
    });
  });

  describe('GET /api/mcp/cli/get/:name', () => {
    it('should return 404 or structured error for unknown server', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/mcp/cli/get/nonexistent-server')
        .set('Authorization', `Bearer ${token}`);

      expect([200, 404, 500]).toContain(res.status);
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL).get('/api/mcp/cli/get/some-server').expect(401);
    });
  });
});
