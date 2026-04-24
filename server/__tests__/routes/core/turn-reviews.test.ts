import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Turn reviews routes', () => {
  let token: string;
  const testSessionId = 'test-session-reviews-123';

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/turn-reviews/:sessionId', () => {
    it('should return reviews for a session', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get(`/api/turn-reviews/${testSessionId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('reviews');
      expect(Array.isArray(res.body.reviews)).toBe(true);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get(`/api/turn-reviews/${testSessionId}`)
        .expect(401);
    });
  });

  describe('POST /api/turn-reviews/:sessionId/:turnIndex', () => {
    it('should create a review for a turn', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post(`/api/turn-reviews/${testSessionId}/0`)
        .set('Authorization', `Bearer ${token}`)
        .send({ rating: 'good', reason: 'Test reason' })
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('review');
    });

    it('should accept poor rating', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post(`/api/turn-reviews/${testSessionId}/1`)
        .set('Authorization', `Bearer ${token}`)
        .send({ rating: 'poor' })
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });

    it('should return 400 for invalid rating', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post(`/api/turn-reviews/${testSessionId}/2`)
        .set('Authorization', `Bearer ${token}`)
        .send({ rating: 'invalid-rating' });

      expect([400, 422]).toContain(res.status);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .post(`/api/turn-reviews/${testSessionId}/0`)
        .send({ rating: 'good' })
        .expect(401);
    });
  });

  describe('DELETE /api/turn-reviews/:sessionId/:turnIndex', () => {
    it('should delete a review', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete(`/api/turn-reviews/${testSessionId}/0`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
    });

    it('should return 401 without auth', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .delete(`/api/turn-reviews/${testSessionId}/0`)
        .expect(401);
    });
  });
});
