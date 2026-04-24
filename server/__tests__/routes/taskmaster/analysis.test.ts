import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('TaskMaster analysis routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  // Note: all analysis routes currently return 501 Not Implemented
  describe('GET /api/taskmaster/tasks/analysis/:projectName', () => {
    it('should return 501 (not yet implemented)', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/tasks/analysis/some-project')
        .set('Authorization', `Bearer ${token}`)
        .expect(501);

      expect(res.body).toBeDefined();
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/tasks/analysis/some-project')
        .expect(401);
    });
  });

  describe('GET /api/taskmaster/tasks/analysis/:projectName/:taskId', () => {
    it('should return 501 (not yet implemented)', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/tasks/analysis/some-project/1')
        .set('Authorization', `Bearer ${token}`)
        .expect(501);

      expect(res.body).toBeDefined();
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/tasks/analysis/some-project/1')
        .expect(401);
    });
  });

  describe('GET /api/taskmaster/tasks/analysis/complexity/:projectName', () => {
    it('should return 501 (not yet implemented)', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/tasks/analysis/complexity/some-project')
        .set('Authorization', `Bearer ${token}`)
        .expect(501);

      expect(res.body).toBeDefined();
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/tasks/analysis/complexity/some-project')
        .expect(401);
    });
  });

  describe('POST /api/taskmaster/tasks/analysis/analyze/:projectName', () => {
    it('should return 501 (not yet implemented)', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/tasks/analysis/analyze/some-project')
        .set('Authorization', `Bearer ${token}`)
        .expect(501);

      expect(res.body).toBeDefined();
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/tasks/analysis/analyze/some-project')
        .expect(401);
    });
  });
});
