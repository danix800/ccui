// server/__tests__/regressions/inbox-rest-history-pagination.test.ts
//
// vc-06 — history pagination, bad cursor → 400.
//
// NOTE: Plan-bug carry-forward — using `@jest/globals` instead of `vitest`
// because this regressions dir is jest-owned (jest.config.js testMatch).

import { describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

jest.unstable_mockModule('@server/middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as express.Request & { user: { id: number; username: string } }).user = {
      id: 1,
      username: 'test',
    };
    next();
  },
}));

// Synthesise 73 rows; mock query returns them via cursor semantics.
const ROWS = Array.from({ length: 73 }, (_, i) => ({
  id: 1000 - i,
  type: 'triage:investigate',
  status: 'handled' as const,
}));

jest.unstable_mockModule('@server/services/inbox/snapshot', () => ({
  buildInboxSnapshotForUser: () => ({
    version: 1,
    fetched_at: 0,
    unread_count: 0,
    items: [],
  }),
  queryInboxHistoryPage: (_userId: number, cursor: number | null, limit: number) => {
    const start = cursor === null ? 0 : ROWS.findIndex((r) => r.id < cursor);
    const slice = start === -1 ? [] : ROWS.slice(start, start + limit);
    return {
      items: slice.map((r) => ({
        id: r.id,
        type: r.type,
        status: r.status,
        target_session_exists: true,
      })),
      next_cursor: slice.length < limit ? null : String(slice[slice.length - 1]?.id ?? ''),
    };
  },
}));

const { default: inboxRouter } = await import('@server/routes/inbox');

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api/inbox', inboxRouter);
  return app;
}

describe('regression: GET /api/inbox/history (vc-06)', () => {
  it('first page returns 50 items + next_cursor', async () => {
    const res = await request(makeApp()).get('/api/inbox/history?limit=50');
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(50);
    expect(res.body.next_cursor).not.toBeNull();
  });

  it('second page (cursor=<last id>, limit=50) returns 23 items + next_cursor=null', async () => {
    const first = await request(makeApp()).get('/api/inbox/history?limit=50');
    const cursor = first.body.next_cursor as string;
    const second = await request(makeApp()).get(`/api/inbox/history?cursor=${cursor}&limit=50`);
    expect(second.status).toBe(200);
    expect(second.body.items).toHaveLength(23);
    expect(second.body.next_cursor).toBeNull();
  });

  it('non-numeric cursor → 400 bad_cursor', async () => {
    const res = await request(makeApp()).get('/api/inbox/history?cursor=abc');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'bad_cursor' });
  });
});
