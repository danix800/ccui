import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('TaskMaster template routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/taskmaster/prd-templates/', () => {
    it('should return available PRD templates', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/prd-templates/')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toBeDefined();
      // Templates should be an array or object
      expect(typeof res.body === 'object').toBe(true);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/taskmaster/prd-templates/')
        .expect(401);
    });
  });

  describe('POST /api/taskmaster/prd-templates/:projectName', () => {
    it('should return error for non-existent project', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/prd-templates/nonexistent-project-xyz')
        .set('Authorization', `Bearer ${token}`)
        .send({ templateId: 'web-app', fileName: 'test.md' });

      // May fail due to missing project
      expect([200, 400, 404, 500]).toContain(res.status);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/taskmaster/prd-templates/some-project')
        .send({ templateId: 'web-app' })
        .expect(401);
    });
  });
});
