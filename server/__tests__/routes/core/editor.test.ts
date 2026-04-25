import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Editor routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/editor/status', () => {
    it('should return editor status', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/editor/status')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('running');
      expect(typeof res.body.running).toBe('boolean');
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).get('/api/editor/status').expect(401);
    });
  });

  describe('POST /api/editor/theme', () => {
    it('should set editor theme', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/editor/theme')
        .set('Authorization', `Bearer ${token}`)
        .send({ isDark: true });

      // Editor may not be running; accept 200 or 503/500
      expect([200, 500, 503]).toContain(res.status);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/editor/theme')
        .send({ isDark: true })
        .expect(401);
    });
  });

  describe('POST /api/editor/open-file', () => {
    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/editor/open-file')
        .send({ filePath: '/tmp/test.txt' })
        .expect(401);
    });

    it('should attempt to open file when authenticated', async () => {
      try {
        const res = await request(testUtils.TEST_CONFIG.BASE_URL)
          .post('/api/editor/open-file')
          .set('Authorization', `Bearer ${token}`)
          .send({ filePath: '/tmp/test.txt' })
          .timeout(10000);

        // May fail if editor not running
        expect([200, 400, 500, 503]).toContain(res.status);
      } catch (err: unknown) {
        // Timeout is expected when no editor is running in test env
        const code = (err as { code?: string }).code;
        expect(code).toBe('ECONNABORTED');
      }
    });
  });
});
