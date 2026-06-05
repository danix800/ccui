// server/__tests__/regressions/hub-ws.test.ts
//
// S5b Task 1.3 — WS broadcaster:
//   (a) handleHubConnection registers + emits current snapshot if any
//   (b) broadcastSnapshot writes JSON to OPEN sockets only
//   (c) close event removes from registry
//   (d) clientCount reflects size

import { EventEmitter } from 'node:events';

import {
  __test_resetClients,
  broadcastSnapshot,
  clientCount,
  handleHubConnection,
} from '@server/index/ws-hub-handler';

import type { HubSnapshot } from '@server/services/hub-agent/types';

class FakeWs extends EventEmitter {
  readyState = 1; // OPEN
  static readonly OPEN = 1;
  sent: string[] = [];
  send(payload: string): void {
    this.sent.push(payload);
  }
  close(): void {
    this.readyState = 3;
    this.emit('close');
  }
}

const snapshot: HubSnapshot = {
  version: 7,
  ranked_at: 100,
  buckets: { hot: [], warm: [], cool: [] },
};

beforeEach(__test_resetClients);

describe('regression: ws-hub-handler', () => {
  it('handleHubConnection adds client + sends initial snapshot when provided', () => {
    const ws = new FakeWs();
    handleHubConnection(ws as never, snapshot);
    expect(clientCount()).toBe(1);
    expect(ws.sent).toHaveLength(1);
    expect(JSON.parse(ws.sent[0])).toMatchObject({ type: 'hub.snapshot', snapshot });
  });

  it('handleHubConnection with no snapshot only registers', () => {
    const ws = new FakeWs();
    handleHubConnection(ws as never, null);
    expect(ws.sent).toHaveLength(0);
    expect(clientCount()).toBe(1);
  });

  it('broadcastSnapshot writes JSON to all OPEN clients', () => {
    const a = new FakeWs();
    const b = new FakeWs();
    handleHubConnection(a as never, null);
    handleHubConnection(b as never, null);
    broadcastSnapshot(snapshot);
    expect(JSON.parse(a.sent[0])).toMatchObject({ type: 'hub.snapshot' });
    expect(JSON.parse(b.sent[0])).toMatchObject({ type: 'hub.snapshot' });
  });

  it('close event prunes client from registry', () => {
    const ws = new FakeWs();
    handleHubConnection(ws as never, null);
    expect(clientCount()).toBe(1);
    ws.close();
    expect(clientCount()).toBe(0);
  });

  it('broadcastSnapshot skips non-OPEN sockets', () => {
    const closed = new FakeWs();
    closed.readyState = 3; // CLOSED
    handleHubConnection(closed as never, null);
    broadcastSnapshot(snapshot);
    expect(closed.sent).toHaveLength(0);
  });
});
