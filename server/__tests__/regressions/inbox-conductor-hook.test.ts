// server/__tests__/regressions/inbox-conductor-hook.test.ts
//
// vc-14 — the hook only triggers broadcast for payload.type starting with 'triage:'.
//
// NOTE: Plan-bug carry-forward — using `@jest/globals` instead of `vitest`
// because this regressions dir is jest-owned (jest.config.js testMatch). The
// canonical pattern for jest+ESM is `jest.unstable_mockModule` + a top-level
// `await import()` AFTER all mock declarations.

import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const broadcastMock = jest.fn();
jest.unstable_mockModule('@server/index/ws-inbox-handler', () => ({
  broadcastInboxToAll: broadcastMock,
}));

type Listener = (row: { id: number; payload: unknown }) => void;
let capturedListener: Listener | null = null;
jest.unstable_mockModule('@server/services/event-bus/subscribe', () => ({
  subscribe: (_opts: unknown, cb: Listener) => {
    capturedListener = cb;
    return { unsubscribe: jest.fn() };
  },
}));

const { startInboxConductorHook, __test_resetConductorHook } =
  await import('@server/services/inbox/conductor-hook');

beforeEach(() => {
  broadcastMock.mockClear();
  capturedListener = null;
  __test_resetConductorHook();
});

describe('regression: inbox conductor hook (vc-14)', () => {
  it('subscribes to source=messages and filters payload.type triage:*', () => {
    startInboxConductorHook();
    expect(capturedListener).not.toBeNull();

    // stuck_signal:idle → ignored
    capturedListener?.({ id: 1, payload: { type: 'stuck_signal:idle' } });
    expect(broadcastMock).not.toHaveBeenCalled();

    // missing type → ignored
    capturedListener?.({ id: 2, payload: {} });
    expect(broadcastMock).not.toHaveBeenCalled();

    // triage:wait → broadcast
    capturedListener?.({ id: 3, payload: { type: 'triage:wait' } });
    expect(broadcastMock).toHaveBeenCalledTimes(1);

    // triage:abort_session → broadcast
    capturedListener?.({ id: 4, payload: { type: 'triage:abort_session' } });
    expect(broadcastMock).toHaveBeenCalledTimes(2);
  });

  it('is idempotent — second start() does not re-subscribe', () => {
    startInboxConductorHook();
    const firstListener = capturedListener;
    startInboxConductorHook();
    expect(capturedListener).toBe(firstListener);
  });
});
