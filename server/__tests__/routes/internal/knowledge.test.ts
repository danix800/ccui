import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Internal knowledge routes', () => {
  let token: string;
  let createdEntryId: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/internal/knowledge', () => {
    it('should return list of knowledge entries', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/knowledge')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('entries');
      expect(Array.isArray(res.body.entries)).toBe(true);
    });

    it('should accept query filters', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/knowledge')
        .set('Authorization', `Bearer ${token}`)
        .query({ category: 'fact', limit: 10, offset: 0 })
        .expect(200);

      expect(res.body).toHaveProperty('entries');
    });

    it('should support text search', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/knowledge')
        .set('Authorization', `Bearer ${token}`)
        .query({ q: 'test' })
        .expect(200);

      expect(res.body).toHaveProperty('entries');
    });
  });

  describe('POST /api/internal/knowledge', () => {
    it('should create a knowledge entry', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/knowledge')
        .set('Authorization', `Bearer ${token}`)
        .send({
          content: 'Test knowledge entry content for integration tests',
          category: 'fact',
          title: 'Test Entry',
          scope: 'global',
        });

      expect([200, 201]).toContain(res.status);
      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('entry');
      expect(res.body.entry).toHaveProperty('id');
      createdEntryId = res.body.entry.id;
    });

    it('should return 400 when required fields are missing', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/knowledge')
        .set('Authorization', `Bearer ${token}`)
        .send({ content: 'Missing required fields' })
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });
  });

  describe('GET /api/internal/knowledge/:entryId', () => {
    it('should return a specific knowledge entry', async () => {
      expect(createdEntryId).toBeDefined();
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get(`/api/internal/knowledge/${createdEntryId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('entry');
      expect(res.body.entry).toHaveProperty('id', createdEntryId);
    });

    it('should return 404 for non-existent entry', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/knowledge/nonexistent-entry-id-xyz')
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    });
  });

  describe('PUT /api/internal/knowledge/:entryId', () => {
    it('should update a knowledge entry confidence', async () => {
      expect(createdEntryId).toBeDefined();
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .put(`/api/internal/knowledge/${createdEntryId}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ confidence: 0.9 })
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('entry');
    });
  });

  describe('POST /api/internal/knowledge/cleanup', () => {
    it('should run knowledge cleanup', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/knowledge/cleanup')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });
  });

  describe('DELETE /api/internal/knowledge/:entryId', () => {
    it('should delete a knowledge entry', async () => {
      expect(createdEntryId).toBeDefined();
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete(`/api/internal/knowledge/${createdEntryId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });

    it('should return 404 for non-existent entry', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete('/api/internal/knowledge/nonexistent-entry-id-xyz')
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    });
  });
});
