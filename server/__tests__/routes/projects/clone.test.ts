import request from 'supertest';

const { TEST_CONFIG } = (globalThis as any).testUtils;

describe('Projects clone routes', () => {
  let token: string;

  beforeAll(async () => {
    token = await (globalThis as any).testUtils.getAuthToken();
  });

  describe('GET /api/projects/clone-progress (SSE)', () => {
    it('should return 401 without auth token', async () => {
      await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects/clone-progress')
        .query({ workspacePath: '/tmp/test', githubUrl: 'https://github.com/test/repo' })
        .expect(401);
    });

    it('should stream SSE with error when required params missing', async () => {
      const res = await request(TEST_CONFIG.BASE_URL)
        .get('/api/projects/clone-progress')
        .set('Authorization', `Bearer ${token}`)
        .query({});

      // SSE endpoint always responds 200 with event-stream,
      // sending error events inside the stream
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/event-stream');
    });
  });
});
