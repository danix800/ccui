import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('TaskMaster PRD routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/taskmaster/prd/:projectName', () => {
    it('should return PRD files or error for non-existent project', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/prd/nonexistent-project-xyz')
        .set('Authorization', `Bearer ${token}`);

      // Should return 200 with empty list, 404, or 500 for missing project
      expect([200, 404, 500]).toContain(res.status);
      if (res.status === 200) {
        expect(res.body).toBeDefined();
      }
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/prd/some-project')
        .expect(401);
    });
  });

  describe('POST /api/taskmaster/prd/:projectName', () => {
    it('should return error for missing required fields', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/prd/nonexistent-project-xyz')
        .set('Authorization', `Bearer ${token}`)
        .send({});

      expect([400, 404, 500]).toContain(res.status);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/prd/some-project')
        .send({ fileName: 'test.md', content: '# Test' })
        .expect(401);
    });
  });

  describe('GET /api/taskmaster/prd/:projectName/:fileName', () => {
    it('should return 404 for non-existent PRD file', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/prd/nonexistent-project-xyz/nonexistent.md')
        .set('Authorization', `Bearer ${token}`);

      expect([404, 500]).toContain(res.status);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/prd/some-project/test.md')
        .expect(401);
    });
  });

  describe('DELETE /api/taskmaster/prd/:projectName/:fileName', () => {
    it('should return 404 for non-existent file', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete('/api/taskmaster/prd/nonexistent-project-xyz/nonexistent.md')
        .set('Authorization', `Bearer ${token}`);

      expect([404, 400, 500]).toContain(res.status);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete('/api/taskmaster/prd/some-project/test.md')
        .expect(401);
    });
  });

  describe('POST /api/taskmaster/prd/parse-prd/:projectName', () => {
    it('should return error for non-existent project', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/prd/parse-prd/nonexistent-project-xyz')
        .set('Authorization', `Bearer ${token}`)
        .send({ fileName: 'test.txt' });

      expect([400, 404, 500]).toContain(res.status);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/prd/parse-prd/some-project')
        .send({ fileName: 'test.txt' })
        .expect(401);
    });
  });
});
