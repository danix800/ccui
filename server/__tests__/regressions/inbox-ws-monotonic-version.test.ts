// server/__tests__/regressions/inbox-ws-monotonic-version.test.ts
//
// vc-12 — version counter monotonically increases per broadcast.
// vc-13 — notifyUserMarkedSeen emits inbox.unread frame only to that user.
//
// NOTE: Plan-bug carry-forward — using `@jest/globals` instead of `vitest`
// because this regressions dir is jest-owned (jest.config.js testMatch). The
// canonical pattern for jest+ESM is `jest.unstable_mockModule` + a top-level
// `await import()` AFTER all mock declarations.

import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.unstable_mockModule('@server/database/users', () => ({
  userDb: { listAllUsers: (): Array<{ id: number }> => [{ id: 1 }, { id: 2 }] },
}));

jest.unstable_mockModule('@server/services/inbox/snapshot', () => ({
  buildInboxSnapshotForUser: (userId: number) => ({
    version: 0,
    fetched_at: 0,
    unread_count: 0,
    items: [],
    _userId: userId, // smuggle for assertion
  }),
}));

const {
  __test_resetClients,
  broadcastInboxToAll,
  clientCount,
  handleInboxConnection,
  notifyUserMarkedSeen,
} = await import('@server/index/ws-inbox-handler');

interface FakeWs {
  readyState: number;
  sent: string[];
  on(event: string, cb: () => void): void;
  send(s: string): void;
  __closeCb?: () => void;
}

function fakeWs(): FakeWs {
  const ws: FakeWs = {
    readyState: 1,
    sent: [],
    on(event, cb): void {
      if (event === 'close') ws.__closeCb = cb;
    },
    send(s): void {
      ws.sent.push(s);
    },
  };
  return ws;
}

beforeEach(() => {
  __test_resetClients();
});

describe('regression: ws-inbox-handler monotonic version (vc-12)', () => {
  it('emits version=1 on first broadcast and increments thereafter', () => {
    const ws = fakeWs();
    handleInboxConnection(ws as never, 1);
    ws.sent.length = 0;

    broadcastInboxToAll();
    broadcastInboxToAll();

    const versions = ws.sent.map(
      (s) => (JSON.parse(s) as { snapshot: { version: number } }).snapshot.version
    );
    expect(versions[0]).toBeGreaterThan(0);
    expect(versions[1]).toBe((versions[0] as number) + 1);
  });

  it('clientCount reflects connect/disconnect', () => {
    const a = fakeWs();
    const b = fakeWs();
    handleInboxConnection(a as never, 1);
    handleInboxConnection(b as never, 2);
    expect(clientCount()).toBe(2);
    a.__closeCb?.();
    expect(clientCount()).toBe(1);
  });

  it('notifyUserMarkedSeen emits inbox.unread (not snapshot) only to that user (vc-13)', () => {
    const userOneSocketA = fakeWs();
    const userOneSocketB = fakeWs();
    const userTwoSocket = fakeWs();
    handleInboxConnection(userOneSocketA as never, 1);
    handleInboxConnection(userOneSocketB as never, 1);
    handleInboxConnection(userTwoSocket as never, 2);
    userOneSocketA.sent.length = 0;
    userOneSocketB.sent.length = 0;
    userTwoSocket.sent.length = 0;

    notifyUserMarkedSeen(1);

    for (const ws of [userOneSocketA, userOneSocketB]) {
      expect(ws.sent).toHaveLength(1);
      const parsed = JSON.parse(ws.sent[0] as string) as { type: string; unread_count: number };
      expect(parsed.type).toBe('inbox.unread');
      expect(parsed.unread_count).toBe(0);
    }
    expect(userTwoSocket.sent).toHaveLength(0);
  });
});
