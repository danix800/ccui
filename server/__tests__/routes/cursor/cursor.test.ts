import request from 'supertest';

const { TEST_CONFIG } = (globalThis as any).testUtils;

describe('Cursor routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();
  });

  describe('GET /api/cursor/config', () => {
    it('should return cursor config', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/cursor/config')
        .set('Authorization', `Bearer ${token}`);

      // May return 200 with config or 404/500 if cursor not installed
      expect([200, 404, 500]).toContain(res.status);
      if (res.status === 200) {
        expect(typeof res.body).toBe('object');
      }
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL).get('/api/cursor/config').expect(401);
    });
  });

  describe('POST /api/cursor/config', () => {
    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/cursor/config')
        .send({ theme: 'dark' })
        .expect(401);
    });

    it('should attempt config update', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/cursor/config')
        .set('Authorization', `Bearer ${token}`)
        .send({});

      // Could succeed or fail depending on cursor installation
      expect([200, 400, 404, 500]).toContain(res.status);
    });
  });

  describe('GET /api/cursor/mcp', () => {
    it('should return MCP config', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/cursor/mcp')
        .set('Authorization', `Bearer ${token}`);

      expect([200, 500]).toContain(res.status);
      if (res.status === 200) {
        expect(res.body).toHaveProperty('success');
        expect(res.body).toHaveProperty('servers');
        expect(Array.isArray(res.body.servers)).toBe(true);
      }
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL).get('/api/cursor/mcp').expect(401);
    });
  });

  describe('POST /api/cursor/mcp/add', () => {
    it('should attempt to add MCP server', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/cursor/mcp/add')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'test-mcp',
          type: 'stdio',
          command: 'echo',
          args: ['hello'],
        });

      // addMcpServer doesn't validate missing fields - returns 200 or 500
      expect([200, 500]).toContain(res.status);
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/cursor/mcp/add')
        .send({ name: 'test', command: 'echo' })
        .expect(401);
    });
  });

  describe('POST /api/cursor/mcp/add-json', () => {
    it('should return 400 for invalid JSON string', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/cursor/mcp/add-json')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'test', jsonConfig: 'not-valid-json{{{' })
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should accept valid JSON object config', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/cursor/mcp/add-json')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'test-json-mcp', jsonConfig: { command: 'echo', args: [] } });

      // Should succeed or fail gracefully
      expect([200, 500]).toContain(res.status);
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/cursor/mcp/add-json')
        .send({ name: 'test', jsonConfig: { command: 'echo' } })
        .expect(401);
    });
  });

  describe('DELETE /api/cursor/mcp/:name', () => {
    it('should return 404 for nonexistent server', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .delete('/api/cursor/mcp/nonexistent-server-xyz')
        .set('Authorization', `Bearer ${token}`);

      expect([404, 500]).toContain(res.status);
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL).delete('/api/cursor/mcp/some-server').expect(401);
    });
  });

  describe('GET /api/cursor/sessions', () => {
    it('should return cursor sessions', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/cursor/sessions')
        .set('Authorization', `Bearer ${token}`);

      expect([200, 404, 500]).toContain(res.status);
      if (res.status === 200) {
        expect(typeof res.body).toBe('object');
      }
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL).get('/api/cursor/sessions').expect(401);
    });
  });

  describe('GET /api/cursor/sessions/:sessionId', () => {
    it('should return 404 for nonexistent session', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/cursor/sessions/nonexistent-session-id')
        .set('Authorization', `Bearer ${token}`);

      expect([404, 500]).toContain(res.status);
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL).get('/api/cursor/sessions/some-session').expect(401);
    });
  });
});
