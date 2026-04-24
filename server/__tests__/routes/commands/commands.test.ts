import request from 'supertest';

const { TEST_CONFIG } = (globalThis as any).testUtils;

describe('Commands routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();
  });

  describe('POST /api/commands/list', () => {
    it('should return built-in commands list', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/commands/list')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(200);

      // Response has { builtIn: [...], custom: [...], provider: [...], count: N }
      expect(res.body).toHaveProperty('builtIn');
      expect(Array.isArray(res.body.builtIn)).toBe(true);
      expect(res.body.builtIn.length).toBeGreaterThan(0);
    });

    it('should include built-in commands like /help', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/commands/list')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(200);

      const commandNames = res.body.builtIn.map((c: any) => c.name);
      expect(commandNames).toContain('/help');
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL).post('/api/commands/list').send({}).expect(401);
    });
  });

  describe('POST /api/commands/execute', () => {
    it('should return 400 when commandName is missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/commands/execute')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should execute /help command', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/commands/execute')
        .set('Authorization', `Bearer ${token}`)
        .send({ commandName: '/help' })
        .expect(200);

      expect(res.body).toHaveProperty('command', '/help');
    });

    it('should execute /clear command', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/commands/execute')
        .set('Authorization', `Bearer ${token}`)
        .send({ commandName: '/clear' })
        .expect(200);

      expect(res.body).toHaveProperty('command', '/clear');
    });

    it('should execute /status command', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .post('/api/commands/execute')
        .set('Authorization', `Bearer ${token}`)
        .send({ commandName: '/status' })
        .expect(200);

      expect(res.body).toHaveProperty('command', '/status');
    });

    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .post('/api/commands/execute')
        .send({ commandName: '/help' })
        .expect(401);
    });
  });
});
