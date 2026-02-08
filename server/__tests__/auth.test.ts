import request from 'supertest';

interface TestConfig {
  BASE_URL: string;
  WS_URL: string;
  TEST_USER: {
    username: string;
    password: string;
  };
  TEST_TIMEOUT: number;
}

interface TestUtils {
  TEST_CONFIG: TestConfig;
  getAuthToken: () => Promise<string>;
  authenticatedRequest: (method: string, path: string, app?: any) => any;
  createWebSocketConnection: (token: string) => any;
  waitForWebSocketMessage: (ws: any, timeout?: number) => Promise<any>;
  cleanupTestResources: () => Promise<void>;
  testProject: {
    path: string;
    name: string;
  };
  testFile: {
    path: string;
    content: string;
  };
}

declare global {
  namespace globalThis {
    var testUtils: TestUtils;
  }
}

const { TEST_CONFIG } = globalThis.testUtils || {} as TestUtils;

describe('Authentication API', () => {
  describe('GET /api/auth/status', () => {
    it('should return authentication status', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/auth/status')
        .expect(200);

      expect(response.body).toHaveProperty('needsSetup');
      expect(response.body).toHaveProperty('isAuthenticated');
      expect(typeof response.body.needsSetup).toBe('boolean');
      expect(typeof response.body.isAuthenticated).toBe('boolean');
    });

    it('should return public endpoint (no auth required)', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/auth/status')
        .expect(200);

      expect(response.status).toBe(200);
    });
  });

  describe('POST /api/auth/register', () => {
    it('should reject registration with short username', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/auth/register')
        .send({
          username: 'ab', // Too short
          password: 'validpassword123'
        })
        .expect(400);

      expect(response.body).toHaveProperty('error');
      expect(response.body.error).toContain('at least 3 characters');
    });

    it('should reject registration with short password', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/auth/register')
        .send({
          username: 'validuser',
          password: '12345' // Too short
        })
        .expect(400);

      expect(response.body).toHaveProperty('error');
      expect(response.body.error).toContain('at least 6 characters');
    });

    it('should reject registration with missing fields', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/auth/register')
        .send({
          username: 'testuser'
          // Missing password
        })
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });
  });

  describe('POST /api/auth/login', () => {
    beforeAll(async () => {
      // Ensure test user exists
      try {
        await request(TEST_CONFIG.BASE_URL)
          .post('/api/auth/register')
          .send(TEST_CONFIG.TEST_USER);
      } catch (error) {
        // User might already exist, ignore error
      }
    });

    it('should login with valid credentials', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/auth/login')
        .send(TEST_CONFIG.TEST_USER)
        .expect(200);

      expect(response.body).toHaveProperty('success', true);
      expect(response.body).toHaveProperty('user');
      expect(response.body).toHaveProperty('token');
      expect(response.body.user).toHaveProperty('id');
      expect(response.body.user).toHaveProperty('username', TEST_CONFIG.TEST_USER.username);
      expect(typeof response.body.token).toBe('string');
    });

    it('should reject login with invalid credentials', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/auth/login')
        .send({
          username: TEST_CONFIG.TEST_USER.username,
          password: 'wrongpassword'
        })
        .expect(401);

      expect(response.body).toHaveProperty('error');
      expect(response.body.error).toContain('Invalid');
    });

    it('should reject login with missing fields', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/auth/login')
        .send({
          username: TEST_CONFIG.TEST_USER.username
          // Missing password
        })
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });

    it('should reject login with non-existent user', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/auth/login')
        .send({
          username: 'nonexistentuser',
          password: 'anypassword'
        })
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });
  });

  describe('GET /api/auth/user', () => {
    let token: string;

    beforeAll(async () => {
      token = await globalThis.testUtils.getAuthToken();
    });

    it('should return user info with valid token', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/auth/user')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('user');
      expect(response.body.user).toHaveProperty('id');
      expect(response.body.user).toHaveProperty('username', TEST_CONFIG.TEST_USER.username);
    });

    it('should reject request without token', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/auth/user')
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should reject request with invalid token', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/auth/user')
        .set('Authorization', 'Bearer invalid-token')
        .expect(403); // API returns 403 for invalid tokens

      expect(response.body).toHaveProperty('error');
    });

    it('should reject request with malformed Authorization header', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .get('/api/auth/user')
        .set('Authorization', 'Invalid-Format')
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });
  });

  describe('POST /api/auth/logout', () => {
    let token: string;

    beforeEach(async () => {
      token = await globalThis.testUtils.getAuthToken();
    });

    it('should logout successfully with valid token', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toHaveProperty('success', true);
    });

    it('should reject logout without token', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/auth/logout')
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should reject logout with invalid token', async () => {
      const response = await request(TEST_CONFIG.BASE_URL)
        .post('/api/auth/logout')
        .set('Authorization', 'Bearer invalid-token')
        .expect(403); // API returns 403 for invalid tokens

      expect(response.body).toHaveProperty('error');
    });
  });
});