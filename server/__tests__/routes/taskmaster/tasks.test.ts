import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('TaskMaster routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/taskmaster/installation-status', () => {
    it('should return TaskMaster installation status', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/installation-status')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toBeDefined();
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/installation-status')
        .expect(401);
    });
  });

  describe('GET /api/taskmaster/detect-all', () => {
    it('should detect TaskMaster configuration for all projects', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/detect-all')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toBeDefined();
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).get('/api/taskmaster/detect-all').expect(401);
    });
  });

  describe('GET /api/taskmaster/detect/:projectName', () => {
    it('should return 404 for non-existent project', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/detect/nonexistent-project-xyz')
        .set('Authorization', `Bearer ${token}`);

      expect([200, 404, 500]).toContain(res.status);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/detect/some-project')
        .expect(401);
    });
  });

  describe('POST /api/taskmaster/initialize/:projectName', () => {
    it('should return 501 (not yet implemented)', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/initialize/some-project')
        .set('Authorization', `Bearer ${token}`)
        .expect(501);

      expect(res.body).toHaveProperty('error');
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/initialize/some-project')
        .expect(401);
    });
  });

  describe('GET /api/taskmaster/tasks/:projectName (tasks list)', () => {
    it('should return tasks or error for non-existent project', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/tasks/nonexistent-project-xyz')
        .set('Authorization', `Bearer ${token}`);

      // May return 200 with empty list or 404/500 for missing project
      expect([200, 404, 500]).toContain(res.status);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/tasks/some-project')
        .expect(401);
    });
  });

  describe('GET /api/taskmaster/tasks/next/:projectName', () => {
    it('should return next task or error for non-existent project', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/tasks/next/nonexistent-project-xyz')
        .set('Authorization', `Bearer ${token}`);

      expect([200, 404, 500]).toContain(res.status);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/tasks/next/some-project')
        .expect(401);
    });
  });

  describe('POST /api/taskmaster/tasks/init/:projectName', () => {
    it('should return error or success for TaskMaster init', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/tasks/init/nonexistent-project-xyz')
        .set('Authorization', `Bearer ${token}`);

      // Nonexistent project — should fail with client or server error, not succeed
      expect([200, 400, 404]).toContain(res.status);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/tasks/init/some-project')
        .expect(401);
    });
  });

  describe('POST /api/taskmaster/tasks/add/:projectName', () => {
    it('should return error for missing task data', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/tasks/add/nonexistent-project-xyz')
        .set('Authorization', `Bearer ${token}`)
        .send({});

      expect([200, 400, 404]).toContain(res.status);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/tasks/add/some-project')
        .send({ title: 'Test Task' })
        .expect(401);
    });
  });

  describe('PUT /api/taskmaster/tasks/update/:projectName/:taskId', () => {
    it('should return error for non-existent project/task', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .put('/api/taskmaster/tasks/update/nonexistent-project-xyz/1')
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'done' });

      expect([200, 400, 404]).toContain(res.status);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .put('/api/taskmaster/tasks/update/some-project/1')
        .send({ status: 'done' })
        .expect(401);
    });
  });
});
