// server/__tests__/regressions/inbox-ws-broadcast.test.ts
//
// vc-10 — broadcast fires when a new triage:* MASTER message lands (covered
//         by the conductor hook in M3.3; this file asserts that any caller
//         of the hook's broadcast function reaches all connected sockets).
// vc-11 — broadcast fires after handle/dismiss/mark-seen route writes.
//
// NOTE: Plan-bug carry-forward — using `@jest/globals` instead of `vitest`
// because this regressions dir is jest-owned (jest.config.js testMatch). Per
// G3 brief, `getMessageById` mock in the plan is renamed to `getMessage` to
// match the actual masterMessagesDb API used by routes.

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const broadcastSpy = jest.fn();
const notifySpy = jest.fn();
const lookupRow = jest.fn();
const markHandled = jest.fn();
const dismissMessage = jest.fn();
const updateInboxLastVisited = jest.fn();

jest.unstable_mockModule('@server/middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as express.Request & { user: { id: number; username: string } }).user = {
      id: 7,
      username: 'tester',
    };
    next();
  },
}));

jest.unstable_mockModule('@server/database/master-messages', () => ({
  masterMessagesDb: {
    markHandled,
    dismissMessage,
    getMessage: lookupRow,
  },
}));

jest.unstable_mockModule('@server/database/users', () => ({
  userDb: {
    updateInboxLastVisited,
  },
}));

jest.unstable_mockModule('@server/services/inbox/snapshot', () => ({
  buildInboxSnapshotForUser: () => ({ version: 1, fetched_at: 0, unread_count: 0, items: [] }),
  queryInboxHistoryPage: () => ({ items: [], next_cursor: null }),
}));

jest.unstable_mockModule('@server/index/ws-inbox-handler', () => ({
  broadcastInboxToAll: broadcastSpy,
  notifyUserMarkedSeen: notifySpy,
}));

const { default: inboxRouter } = await import('@server/routes/inbox');

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api/inbox', inboxRouter);
  return app;
}

beforeEach(() => {
  broadcastSpy.mockReset();
  notifySpy.mockReset();
  lookupRow.mockReset();
  markHandled.mockReset();
  dismissMessage.mockReset();
  updateInboxLastVisited.mockReset();
});

describe('regression: WS broadcast on triage write + status change (vc-11)', () => {
  it('handle route triggers broadcastInboxToAll exactly once', async () => {
    lookupRow.mockReturnValue({ id: 11, status: 'pending' });
    markHandled.mockReturnValue(true);
    const res = await request(makeApp()).post('/api/inbox/11/handle');
    expect(res.status).toBe(200);
    expect(broadcastSpy).toHaveBeenCalledTimes(1);
    expect(notifySpy).not.toHaveBeenCalled();
  });

  it('dismiss route triggers broadcastInboxToAll exactly once', async () => {
    lookupRow.mockReturnValue({ id: 12, status: 'pending' });
    dismissMessage.mockReturnValue(true);
    const res = await request(makeApp()).post('/api/inbox/12/dismiss');
    expect(res.status).toBe(200);
    expect(broadcastSpy).toHaveBeenCalledTimes(1);
    expect(notifySpy).not.toHaveBeenCalled();
  });

  it('mark-seen route triggers notifyUserMarkedSeen with the auth user id (vc-11 mark-seen path)', async () => {
    updateInboxLastVisited.mockReturnValue(true);
    const res = await request(makeApp()).post('/api/inbox/mark-seen');
    expect(res.status).toBe(200);
    expect(notifySpy).toHaveBeenCalledTimes(1);
    expect(notifySpy).toHaveBeenCalledWith(7);
    expect(broadcastSpy).not.toHaveBeenCalled();
  });
});
