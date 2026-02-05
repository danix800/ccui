const request = require('supertest');

describe('Simple API Test', () => {
  const BASE_URL = 'http://localhost:3003';

  it('should respond to health check endpoint', async () => {
    const response = await request(BASE_URL)
      .get('/health')
      .expect(200);

    expect(response.body).toHaveProperty('status', 'ok');
    expect(response.body).toHaveProperty('timestamp');
  });

  it('should respond to auth status endpoint', async () => {
    const response = await request(BASE_URL)
      .get('/api/auth/status')
      .expect(200);

    expect(response.body).toHaveProperty('needsSetup');
    expect(response.body).toHaveProperty('isAuthenticated');
  });
});