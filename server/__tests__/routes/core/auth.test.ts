import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Auth routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/auth/status', () => {
    it('should return auth status', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL).get('/api/auth/status').expect(200);

      expect(res.body).toHaveProperty('needsSetup');
      expect(res.body).toHaveProperty('isAuthenticated');
      expect(typeof res.body.needsSetup).toBe('boolean');
    });
  });

  describe('POST /api/auth/login', () => {
    it('should login with valid credentials', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/auth/login')
        .send(testUtils.TEST_CONFIG.TEST_USER)
        .expect(200);

      expect(res.body).toHaveProperty('token');
      expect(res.body).toHaveProperty('user');
      expect(typeof res.body.token).toBe('string');
    });

    it('should reject invalid credentials', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/auth/login')
        .send({ username: 'test', password: 'wrongpassword' });

      expect([401, 400]).toContain(res.status);
    });

    it('should return 400 when body is missing', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL).post('/api/auth/login').send({});

      expect([400, 401]).toContain(res.status);
    });
  });

  describe('GET /api/auth/user', () => {
    it('should return current user with valid token', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/auth/user')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('user');
      expect(res.body.user).toHaveProperty('username');
    });

    it('should return 401 without token', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).get('/api/auth/user').expect(401);
    });

    it('should return 401 or 403 with invalid token', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/auth/user')
        .set('Authorization', 'Bearer invalid.token.here');

      expect([401, 403]).toContain(res.status);
    });
  });

  describe('POST /api/auth/logout', () => {
    it('should logout successfully with valid token', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });

    it('should return 401 without token', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).post('/api/auth/logout').expect(401);
    });
  });
});
