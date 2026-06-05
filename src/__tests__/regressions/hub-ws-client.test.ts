// src/__tests__/regressions/hub-ws-client.test.ts
//
// S5b Task 4.1 — hub-ws client:
//   - connect(): opens /ws/hub with auth token query
//   - onSnapshot(cb): receives parsed snapshots
//   - close(): tears down + no further snapshots
//   - reconnect: on unexpected close schedules backoff (deferred to
//     a follow-up — verified by reading source; not exercised here to
//     avoid coupling tests to setTimeout/window timer machinery).
//
// We swap globalThis.WebSocket with a FakeWs that records URLs and
// exposes triggers to drive open / message / close in tests. The
// hub-ws module references `WebSocket.OPEN` so we expose that on the
// fake too.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { connectHubWs } from '@/utils/hub-ws';

class FakeWs {
  static OPEN = 1;
  static instances: FakeWs[] = [];
  readyState = 0;
  onopen?: () => void;
  onclose?: (evt: { code: number; wasClean: boolean }) => void;
  onmessage?: (evt: { data: string }) => void;
  onerror?: (e: unknown) => void;
  constructor(public url: string) {
    FakeWs.instances.push(this);
  }
  triggerOpen(): void {
    this.readyState = 1;
    this.onopen?.();
  }
  triggerMessage(data: unknown): void {
    this.onmessage?.({ data: JSON.stringify(data) });
  }
  triggerClose(code = 1006): void {
    this.readyState = 3;
    this.onclose?.({ code, wasClean: false });
  }
  close(): void {
    this.readyState = 3;
    this.onclose?.({ code: 1000, wasClean: true });
  }
}

const originalWs = globalThis.WebSocket;
const originalLocation = window.location;

beforeEach(() => {
  FakeWs.instances = [];
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeWs;
  localStorage.setItem('auth-token', 'token-123');
  Object.defineProperty(window, 'location', {
    value: { protocol: 'http:', host: 'localhost:3000' },
    writable: true,
    configurable: true,
  });
});

afterEach(() => {
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = originalWs;
  Object.defineProperty(window, 'location', {
    value: originalLocation,
    writable: true,
    configurable: true,
  });
  localStorage.removeItem('auth-token');
});

describe('regression: hub-ws client', () => {
  it('opens /ws/hub with token in querystring', () => {
    connectHubWs(() => {});
    expect(FakeWs.instances).toHaveLength(1);
    expect(FakeWs.instances[0].url).toMatch(/\/ws\/hub\?token=token-123$/);
  });

  it('uses wss:// when window.location.protocol is https:', () => {
    Object.defineProperty(window, 'location', {
      value: { protocol: 'https:', host: 'example.com' },
      writable: true,
      configurable: true,
    });
    connectHubWs(() => {});
    expect(FakeWs.instances[0].url).toMatch(/^wss:\/\/example\.com\/ws\/hub/);
  });

  it('delivers parsed snapshot to onSnapshot', () => {
    const snapshots: unknown[] = [];
    connectHubWs((s) => snapshots.push(s));
    const inst = FakeWs.instances[0];
    inst.triggerOpen();
    inst.triggerMessage({
      type: 'hub.snapshot',
      snapshot: { version: 3, buckets: { hot: [], warm: [], cool: [] } },
    });
    expect(snapshots).toEqual([{ version: 3, buckets: { hot: [], warm: [], cool: [] } }]);
  });

  it('ignores non-hub.snapshot messages', () => {
    const snapshots: unknown[] = [];
    connectHubWs((s) => snapshots.push(s));
    const inst = FakeWs.instances[0];
    inst.triggerOpen();
    inst.triggerMessage({ type: 'pong' });
    expect(snapshots).toHaveLength(0);
  });

  it('handle.close() prevents further callbacks', () => {
    const snapshots: unknown[] = [];
    const handle = connectHubWs((s) => snapshots.push(s));
    handle.close();
    const inst = FakeWs.instances[0];
    inst.triggerMessage({ type: 'hub.snapshot', snapshot: { version: 7 } });
    expect(snapshots).toHaveLength(0);
  });

  it('returns a handle whose isOpen reflects readyState', () => {
    const handle = connectHubWs(() => {});
    const inst = FakeWs.instances[0];
    expect(handle.isOpen()).toBe(false);
    inst.triggerOpen();
    expect(handle.isOpen()).toBe(true);
    handle.close();
    expect(handle.isOpen()).toBe(false);
  });

  it('returns no-op handle and does not open a socket when auth-token is missing', () => {
    localStorage.removeItem('auth-token');
    const handle = connectHubWs(() => {});
    expect(FakeWs.instances).toHaveLength(0);
    expect(handle.isOpen()).toBe(false);
    // close() on the noop handle must not throw
    handle.close();
  });
});
