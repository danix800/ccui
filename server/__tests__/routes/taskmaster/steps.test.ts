import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('TaskMaster steps routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  // Note: all steps routes currently return 501 Not Implemented
  describe('GET /api/taskmaster/tasks/steps/:projectName/:taskId', () => {
    it('should return 501 (not yet implemented)', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/tasks/steps/some-project/1')
        .set('Authorization', `Bearer ${token}`)
        .expect(501);

      expect(res.body).toBeDefined();
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/tasks/steps/some-project/1')
        .expect(401);
    });
  });

  describe('POST /api/taskmaster/tasks/steps/:projectName/:taskId', () => {
    it('should return 501 (not yet implemented)', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/tasks/steps/some-project/1')
        .set('Authorization', `Bearer ${token}`)
        .send({ description: 'Test step' })
        .expect(501);

      expect(res.body).toBeDefined();
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/tasks/steps/some-project/1')
        .send({ description: 'Test step' })
        .expect(401);
    });
  });

  describe('PUT /api/taskmaster/tasks/steps/:projectName/:taskId/:stepId', () => {
    it('should return 501 (not yet implemented)', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .put('/api/taskmaster/tasks/steps/some-project/1/1')
        .set('Authorization', `Bearer ${token}`)
        .send({ completed: true })
        .expect(501);

      expect(res.body).toBeDefined();
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .put('/api/taskmaster/tasks/steps/some-project/1/1')
        .send({ completed: true })
        .expect(401);
    });
  });

  describe('DELETE /api/taskmaster/tasks/steps/:projectName/:taskId/:stepId', () => {
    it('should return 501 (not yet implemented)', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete('/api/taskmaster/tasks/steps/some-project/1/1')
        .set('Authorization', `Bearer ${token}`)
        .expect(501);

      expect(res.body).toBeDefined();
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete('/api/taskmaster/tasks/steps/some-project/1/1')
        .expect(401);
    });
  });
});
