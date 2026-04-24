import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Internal notebooks routes', () => {
  let token: string;
  let notebookId: number;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/internal/notebooks', () => {
    it('should return list of notebooks', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/notebooks')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('notebooks');
      expect(Array.isArray(res.body.notebooks)).toBe(true);
    });
  });

  describe('POST /api/internal/notebooks', () => {
    it('should create a notebook', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/notebooks')
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Internal Test Notebook', content: '# Internal test' });

      expect([200, 201]).toContain(res.status);
      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('notebook');
      notebookId = res.body.notebook?.id;
    });
  });

  describe('GET /api/internal/notebooks/:id', () => {
    it('should return a specific notebook', async () => {
      if (!notebookId) return;
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get(`/api/internal/notebooks/${notebookId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('notebook');
      expect(res.body.notebook.id).toBe(notebookId);
    });

    it('should return 404 for non-existent notebook', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/notebooks/999999')
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    });
  });

  describe('PUT /api/internal/notebooks/:id', () => {
    it('should update a notebook', async () => {
      if (!notebookId) return;
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .put(`/api/internal/notebooks/${notebookId}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Updated Internal Notebook' })
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body.notebook.title).toBe('Updated Internal Notebook');
    });

    it('should return 404 for non-existent notebook', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .put('/api/internal/notebooks/999999')
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Test' })
        .expect(404);
    });
  });

  describe('DELETE /api/internal/notebooks/:id', () => {
    it('should delete a notebook', async () => {
      if (!notebookId) return;
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete(`/api/internal/notebooks/${notebookId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });

    it('should return 404 for non-existent notebook', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete('/api/internal/notebooks/999999')
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    });
  });
});
