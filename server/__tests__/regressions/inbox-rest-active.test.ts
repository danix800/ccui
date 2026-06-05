// server/__tests__/regressions/inbox-rest-active.test.ts
//
// vc-05 — /api/inbox/active requires auth.
//
// NOTE: Plan-bug carry-forward — plan specifies `from 'vitest'` but this
// regressions dir is jest-owned (jest.config.js testMatch). Using
// `@jest/globals` (same pattern as inbox-snapshot-builder.test.ts).

import { describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

jest.unstable_mockModule('@server/middleware/auth', () => ({
  authenticateToken: (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const auth = req.headers['authorization'];
    if (!auth) {
      res.status(401).json({ error: 'unauthorized', message: 'No token' });
      return;
    }
    (req as express.Request & { user: { id: number; username: string } }).user = {
      id: 1,
      username: 'test',
    };
    next();
  },
}));

jest.unstable_mockModule('@server/services/inbox/snapshot', () => ({
  buildInboxSnapshotForUser: () => ({
    version: 1,
    fetched_at: 12345,
    unread_count: 0,
    items: [],
  }),
  queryInboxHistoryPage: () => ({ items: [], next_cursor: null }),
}));

const { default: inboxRouter } = await import('@server/routes/inbox');

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api/inbox', inboxRouter);
  return app;
}

describe('regression: GET /api/inbox/active (vc-05)', () => {
  it('returns 401 without auth header', async () => {
    const res = await request(makeApp()).get('/api/inbox/active');
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: 'unauthorized' });
  });

  it('returns the snapshot when authenticated', async () => {
    const res = await request(makeApp()).get('/api/inbox/active').set('authorization', 'Bearer x');
    expect(res.status).toBe(200);
    expect(res.body.snapshot).toMatchObject({ version: 1, items: [] });
  });
});
