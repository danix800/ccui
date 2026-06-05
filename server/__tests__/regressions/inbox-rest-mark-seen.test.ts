// server/__tests__/regressions/inbox-rest-mark-seen.test.ts
//
// vc-09 — mark-seen writes server-now-ms to users.inbox_last_visited_at
// and emits the cross-tab synthetic frame.
//
// NOTE: Plan-bug carry-forward — using `@jest/globals` instead of `vitest`
// because this regressions dir is jest-owned (jest.config.js testMatch).

import { describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const updateInboxLastVisited = jest.fn();
const notifyUserMarkedSeen = jest.fn();

jest.unstable_mockModule('@server/middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as express.Request & { user: { id: number; username: string } }).user = {
      id: 1,
      username: 'test',
    };
    next();
  },
}));

jest.unstable_mockModule('@server/database/users', () => ({
  userDb: { updateInboxLastVisited },
}));

jest.unstable_mockModule('@server/services/inbox/snapshot', () => ({
  buildInboxSnapshotForUser: () => ({ version: 1, fetched_at: 0, unread_count: 0, items: [] }),
  queryInboxHistoryPage: () => ({ items: [], next_cursor: null }),
}));

jest.unstable_mockModule('@server/index/ws-inbox-handler', () => ({
  broadcastInboxToAll: jest.fn(),
  notifyUserMarkedSeen,
}));

jest.unstable_mockModule('@server/database/master-messages', () => ({
  masterMessagesDb: { markHandled: jest.fn(), dismissMessage: jest.fn(), getMessage: jest.fn() },
}));

const { default: inboxRouter } = await import('@server/routes/inbox');

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api/inbox', inboxRouter);
  return app;
}

describe('regression: POST /api/inbox/mark-seen (vc-09)', () => {
  it('writes a value within 5s of server now and triggers cross-tab frame', async () => {
    const before = Date.now();
    const res = await request(makeApp()).post('/api/inbox/mark-seen');
    const after = Date.now();

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(updateInboxLastVisited).toHaveBeenCalledTimes(1);
    const args = updateInboxLastVisited.mock.calls[0] as [number, number];
    expect(args[0]).toBe(1); // userId
    expect(args[1]).toBeGreaterThanOrEqual(before);
    expect(args[1]).toBeLessThanOrEqual(after);
    expect(Math.abs(args[1] - Date.now())).toBeLessThan(5000);

    expect(notifyUserMarkedSeen).toHaveBeenCalledWith(1);
  });
});
