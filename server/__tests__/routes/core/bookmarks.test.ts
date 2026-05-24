import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Bookmarks routes', () => {
  let token: string;
  const testSessionId = 'test-session-bookmarks-123';
  const testMessageId = 'test-message-bookmarks-abc';

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/bookmarks/:sessionId', () => {
    it('should return bookmarks array for a session', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get(`/api/bookmarks/${testSessionId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('bookmarks');
      expect(Array.isArray(res.body.bookmarks)).toBe(true);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get(`/api/bookmarks/${testSessionId}`)
        .expect(401);
    });
  });

  describe('POST /api/bookmarks/:sessionId/:messageId', () => {
    it('should add a bookmark on first toggle', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post(`/api/bookmarks/${testSessionId}/${testMessageId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('action', 'added');
      expect(res.body).toHaveProperty('bookmark');
    });

    it('should remove a bookmark on second toggle', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post(`/api/bookmarks/${testSessionId}/${testMessageId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('action', 'removed');
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post(`/api/bookmarks/${testSessionId}/${testMessageId}`)
        .expect(401);
    });
  });

  describe('DELETE /api/bookmarks/:sessionId/:messageId', () => {
    it('should delete an existing bookmark', async () => {
      // First create a bookmark to delete
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post(`/api/bookmarks/${testSessionId}/${testMessageId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete(`/api/bookmarks/${testSessionId}/${testMessageId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete(`/api/bookmarks/${testSessionId}/${testMessageId}`)
        .expect(401);
    });
  });
});
