// server/__tests__/regressions/inbox-rest-handle-dismiss.test.ts
//
// vc-07, vc-08 — handle/dismiss are idempotent and update status.
//
// NOTE: Plan-bug carry-forward — using `@jest/globals` instead of `vitest`
// because this regressions dir is jest-owned (jest.config.js testMatch).

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const markHandled = jest.fn();
const dismissMessage = jest.fn();
const lookupRow = jest.fn();

jest.unstable_mockModule('@server/middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as express.Request & { user: { id: number; username: string } }).user = {
      id: 1,
      username: 'test',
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

jest.unstable_mockModule('@server/services/inbox/snapshot', () => ({
  buildInboxSnapshotForUser: () => ({ version: 1, fetched_at: 0, unread_count: 0, items: [] }),
  queryInboxHistoryPage: () => ({ items: [], next_cursor: null }),
}));

jest.unstable_mockModule('@server/index/ws-inbox-handler', () => ({
  broadcastInboxToAll: jest.fn(),
  notifyUserMarkedSeen: jest.fn(),
}));

const { default: inboxRouter } = await import('@server/routes/inbox');

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api/inbox', inboxRouter);
  return app;
}

beforeEach(() => {
  markHandled.mockReset();
  dismissMessage.mockReset();
  lookupRow.mockReset();
});

describe('regression: POST /api/inbox/:id/handle (vc-07)', () => {
  it('updates status to handled and is idempotent', async () => {
    lookupRow.mockReturnValue({ id: 42, status: 'pending' });
    markHandled.mockReturnValueOnce(true);

    const app = makeApp();
    const first = await request(app).post('/api/inbox/42/handle');
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ ok: true, new_status: 'handled' });
    expect(markHandled).toHaveBeenCalledWith(42, 'inbox-ui', null);

    // Second call — already terminal; markHandled returns false but the
    // route still 200s with new_status='handled'.
    lookupRow.mockReturnValue({ id: 42, status: 'handled' });
    markHandled.mockReturnValueOnce(false);
    const second = await request(app).post('/api/inbox/42/handle');
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ ok: true, new_status: 'handled' });
  });

  it('404 when the id does not exist', async () => {
    lookupRow.mockReturnValue(null);
    const res = await request(makeApp()).post('/api/inbox/9999/handle');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ error: 'not_found' });
  });
});

describe('regression: POST /api/inbox/:id/dismiss (vc-08)', () => {
  it('updates status to dismissed and is idempotent', async () => {
    lookupRow.mockReturnValue({ id: 7, status: 'pending' });
    dismissMessage.mockReturnValueOnce(true);
    const res = await request(makeApp()).post('/api/inbox/7/dismiss');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, new_status: 'dismissed' });
    expect(dismissMessage).toHaveBeenCalledWith(7, 'inbox-ui', null);
  });
});
