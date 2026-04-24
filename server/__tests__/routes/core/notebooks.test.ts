import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Notebooks routes (user-facing)', () => {
  let token: string;
  let notebookId: number;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/notebooks', () => {
    it('should return list of notebooks', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/notebooks')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('notebooks');
      expect(Array.isArray(res.body.notebooks)).toBe(true);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).get('/api/notebooks').expect(401);
    });
  });

  describe('POST /api/notebooks', () => {
    it('should create a new notebook', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/notebooks')
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Test Notebook', content: '# Test content' })
        .expect(201);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('notebook');
      expect(res.body.notebook).toHaveProperty('id');
      notebookId = res.body.notebook.id;
    });

    it('should create notebook with defaults when no body', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/notebooks')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(201);

      expect(res.body).toHaveProperty('success', true);
      // Clean up this extra notebook
      if (res.body.notebook?.id) {
        await request(testUtils.TEST_CONFIG.BASE_URL)
          .delete(`/api/notebooks/${res.body.notebook.id}`)
          .set('Authorization', `Bearer ${token}`);
      }
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/notebooks')
        .send({ title: 'Test' })
        .expect(401);
    });
  });

  describe('GET /api/notebooks/:id', () => {
    it('should return a specific notebook', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get(`/api/notebooks/${notebookId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('notebook');
      expect(res.body.notebook.id).toBe(notebookId);
    });

    it('should return 404 for non-existent notebook', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/notebooks/999999')
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).get(`/api/notebooks/${notebookId}`).expect(401);
    });
  });

  describe('PUT /api/notebooks/:id', () => {
    it('should update a notebook', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .put(`/api/notebooks/${notebookId}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Updated Notebook', content: '# Updated' })
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body.notebook.title).toBe('Updated Notebook');
    });

    it('should return 404 for non-existent notebook', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .put('/api/notebooks/999999')
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Test' })
        .expect(404);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .put(`/api/notebooks/${notebookId}`)
        .send({ title: 'Test' })
        .expect(401);
    });
  });

  describe('DELETE /api/notebooks/:id', () => {
    it('should delete a notebook', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete(`/api/notebooks/${notebookId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });

    it('should return 404 for already deleted notebook', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete(`/api/notebooks/${notebookId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL).delete('/api/notebooks/999999').expect(401);
    });
  });
});
