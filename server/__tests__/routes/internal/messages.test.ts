import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Internal master messages routes', () => {
  let token: string;
  let createdMessageId: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('GET /api/internal/master/messages/stats', () => {
    it('should return message statistics', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/master/messages/stats')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('stats');
    });
  });

  describe('GET /api/internal/master/messages/pending', () => {
    it('should return pending messages', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/master/messages/pending')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('messages');
      expect(Array.isArray(res.body.messages)).toBe(true);
    });

    it('should accept priority filter', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/master/messages/pending')
        .set('Authorization', `Bearer ${token}`)
        .query({ priority: 'high', limit: 5 })
        .expect(200);

      expect(res.body).toHaveProperty('messages');
    });
  });

  describe('GET /api/internal/master/messages/recent', () => {
    it('should return recent messages', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/master/messages/recent')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('messages');
      expect(Array.isArray(res.body.messages)).toBe(true);
    });
  });

  describe('POST /api/internal/master/messages', () => {
    it('should create a master message', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/master/messages')
        .set('Authorization', `Bearer ${token}`)
        .send({
          fromSessionId: 'test-session-id',
          fromProjectPath: '/tmp/test',
          type: 'info',
          summary: 'Integration test message',
        })
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('messageId');
      createdMessageId = res.body.messageId;
    });

    it('should return 400 when required fields are missing', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/master/messages')
        .set('Authorization', `Bearer ${token}`)
        .send({ type: 'info' })
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });
  });

  describe('GET /api/internal/master/messages/:messageId', () => {
    it('should return a specific message', async () => {
      expect(createdMessageId).toBeDefined();
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get(`/api/internal/master/messages/${createdMessageId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('success', true);
      expect(res.body).toHaveProperty('message');
    });

    it('should return 404 for non-existent message', async () => {
      await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/internal/master/messages/999999')
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    });
  });
});
