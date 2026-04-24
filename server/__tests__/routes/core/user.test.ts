import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('User routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/user/git-config', () => {
    it('should return git configuration', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/user/git-config')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('gitName');
      expect(res.body).toHaveProperty('gitEmail');
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).get('/api/user/git-config').expect(401);
    });
  });

  describe('POST /api/user/git-config', () => {
    it('should update git configuration', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/user/git-config')
        .set('Authorization', `Bearer ${token}`)
        .send({ gitName: 'Test User', gitEmail: 'test@example.com' })
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/user/git-config')
        .send({ gitName: 'Test', gitEmail: 'test@test.com' })
        .expect(401);
    });
  });

  describe('GET /api/user/onboarding-status', () => {
    it('should return onboarding status', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/user/onboarding-status')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('hasCompletedOnboarding');
      expect(typeof res.body.hasCompletedOnboarding).toBe('boolean');
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).get('/api/user/onboarding-status').expect(401);
    });
  });

  describe('POST /api/user/complete-onboarding', () => {
    it('should complete onboarding', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/user/complete-onboarding')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/user/complete-onboarding')
        .expect(401);
    });
  });
});
