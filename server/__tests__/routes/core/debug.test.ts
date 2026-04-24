import request from 'supertest';

import testUtils from '@root/server/__tests__/setup';

describe('Debug routes', () => {
  describe('GET /api/debug/memory', () => {
    it('should return memory diagnostics', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/debug/memory')
        .expect(200);

      expect(res.body).toHaveProperty('timestamp');
      expect(res.body).toHaveProperty('processMemory');
    });
  });

  describe('GET /api/debug/memory/samples', () => {
    it('should return memory samples', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/debug/memory/samples')
        .expect(200);

      expect(res.body).toBeDefined();
    });
  });

  describe('GET /api/debug/memory/sample', () => {
    it('should return a memory sample (short duration)', async () => {
      // Use minimal duration=1&interval=1 so test completes in ~1 second
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/debug/memory/sample')
        .query({ duration: 1, interval: 1 })
        .timeout(10000)
        .expect(200);

      expect(res.body).toHaveProperty('samplesCollected');
      expect(res.body).toHaveProperty('samples');
    });
  });

  describe('GET /api/debug/memory/event-listeners', () => {
    it('should return event listener information', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/debug/memory/event-listeners')
        .expect(200);

      expect(res.body).toBeDefined();
    });
  });

  describe('POST /api/debug/memory/gc', () => {
    it('should respond to GC request (may return 400 if --expose-gc not set)', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL).post('/api/debug/memory/gc');

      // 200 if GC is exposed, 400 if not
      expect([200, 400]).toContain(res.status);
      expect(res.body).toBeDefined();
    });
  });

  describe('GET /api/debug/worktrees', () => {
    it('should return worktree information', async () => {
      const res = await request(testUtils.TEST_CONFIG.BASE_URL)
        .get('/api/debug/worktrees')
        .expect(200);

      expect(res.body).toBeDefined();
    });
  });
});
