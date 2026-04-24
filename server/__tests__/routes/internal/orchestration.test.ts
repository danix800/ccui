import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Internal orchestration routes', () => {
  let token: string;
  let createdTaskId: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/internal/orchestration/stats', () => {
    it('should return orchestration statistics', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/orchestration/stats')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('stats');
    });
  });

  describe('GET /api/internal/orchestration/tasks', () => {
    it('should return list of orchestration tasks', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/orchestration/tasks')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('tasks');
      expect(Array.isArray(res.body.tasks)).toBe(true);
    });

    it('should accept status filter', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/orchestration/tasks')
        .set('Authorization', `Bearer ${token}`)
        .query({ status: 'pending' })
        .expect(200);

      expect(res.body).toHaveProperty('tasks');
    });
  });

  describe('GET /api/internal/orchestration/tasks/ready', () => {
    it('should return ready tasks', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/orchestration/tasks/ready')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('tasks');
      expect(Array.isArray(res.body.tasks)).toBe(true);
    });
  });

  describe('POST /api/internal/orchestration/tasks', () => {
    it('should create an orchestration task', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/orchestration/tasks')
        .set('Authorization', `Bearer ${token}`)
        .send({
          id: `test-task-${Date.now()}`,
          title: 'Integration Test Task',
          description: 'A task created by integration tests',
        });

      expect([200, 201]).toContain(res.status);
      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('task');
      createdTaskId = res.body.task?.id;
    });

    it('should return 400 when id or title is missing', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/orchestration/tasks')
        .set('Authorization', `Bearer ${token}`)
        .send({ description: 'Missing id and title' })
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });
  });

  describe('GET /api/internal/orchestration/tasks/:taskId', () => {
    it('should return a specific task', async () => {
      expect(createdTaskId).toBeDefined();
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get(`/api/internal/orchestration/tasks/${createdTaskId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('task');
      expect(res.body.task).toHaveProperty('id', createdTaskId);
    });

    it('should return 404 for non-existent task', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/orchestration/tasks/nonexistent-task-xyz')
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    });
  });

  describe('PUT /api/internal/orchestration/tasks/:taskId', () => {
    it('should update task status', async () => {
      expect(createdTaskId).toBeDefined();
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .put(`/api/internal/orchestration/tasks/${createdTaskId}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: 'completed' })
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });
  });

  describe('DELETE /api/internal/orchestration/tasks/:taskId', () => {
    it('should delete a task', async () => {
      expect(createdTaskId).toBeDefined();
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete(`/api/internal/orchestration/tasks/${createdTaskId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });

    it('should return 200 for non-existent task (deleted: false)', async () => {
      // The delete endpoint always returns 200 with deleted: false for non-existent tasks
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete('/api/internal/orchestration/tasks/nonexistent-task-xyz')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });
  });
});
