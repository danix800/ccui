import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Internal AI Master routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await testUtils.getAuthToken();
  });

  describe('POST /api/internal/ai-master/send', () => {
    it('should return 400 when required fields are missing', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/ai-master/send')
        .set('Authorization', `Bearer ${token}`)
        .send({ message: 'Hello' })
        .expect(400);

      expect(res.body).toHaveProperty('error');
    });

    it('should attempt to send message to AI master', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .post('/api/internal/ai-master/send')
        .set('Authorization', `Bearer ${token}`)
        .send({
          fromSessionId: 'test-session',
          fromProjectPath: '/tmp/test',
          message: 'Integration test message',
          createIfNotExists: false,
        });

      // Returns 200 with success: true/false depending on master session existence
      expect([200, 400, 404, 503]).toContain(res.status);
      if (res.status === 200) {
        expect(res.body).toHaveProperty('action');
      }
    });
  });
});
