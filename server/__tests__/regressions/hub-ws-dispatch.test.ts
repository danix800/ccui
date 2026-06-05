// server/__tests__/regressions/hub-ws-dispatch.test.ts
//
// S5b Task 3.2 — confirm ws-connection-manager routes /ws/hub to
// handleHubConnection. We exercise the routing helper directly with stub
// handlers instead of spinning a real ws server.

import { EventEmitter } from 'node:events';

import { __test_routeConnection } from '@server/index/ws-connection-manager';
import { __test_resetClients, clientCount } from '@server/index/ws-hub-handler';

class FakeWs extends EventEmitter {
  readyState = 1;
  sent: string[] = [];
  send(p: string): void {
    this.sent.push(p);
  }
  close(): void {
    this.readyState = 3;
    this.emit('close');
  }
}

beforeEach(__test_resetClients);

describe('regression: ws-connection-manager /ws/hub dispatch', () => {
  const noop = () => {
    /* no-op for non-hub paths */
  };

  it('routes /ws/hub pathname to handleHubConnection (client registered)', () => {
    const ws = new FakeWs();
    __test_routeConnection(ws as never, '/ws/hub', {
      handleChatConnection: noop,
      handleShellConnection: noop,
      handleAsrConnection: noop,
    });
    expect(clientCount()).toBe(1);
  });

  it('does NOT register hub client for /ws', () => {
    const ws = new FakeWs();
    __test_routeConnection(ws as never, '/ws', {
      handleChatConnection: noop,
      handleShellConnection: noop,
      handleAsrConnection: noop,
    });
    expect(clientCount()).toBe(0);
  });

  it('does NOT register hub client for /shell or /asr', () => {
    const a = new FakeWs();
    const b = new FakeWs();
    __test_routeConnection(a as never, '/shell', {
      handleChatConnection: noop,
      handleShellConnection: noop,
      handleAsrConnection: noop,
    });
    __test_routeConnection(b as never, '/asr', {
      handleChatConnection: noop,
      handleShellConnection: noop,
      handleAsrConnection: noop,
    });
    expect(clientCount()).toBe(0);
  });

  it('closes the socket for unknown pathnames', () => {
    const ws = new FakeWs();
    __test_routeConnection(ws as never, '/wat', {
      handleChatConnection: noop,
      handleShellConnection: noop,
      handleAsrConnection: noop,
    });
    expect(ws.readyState).toBe(3);
    expect(clientCount()).toBe(0);
  });
});
