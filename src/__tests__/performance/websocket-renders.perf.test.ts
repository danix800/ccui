/**
 * Performance regression test: WebSocket external store renders.
 *
 * Verifies that the useSyncExternalStore-based message store
 * does not cause unnecessary re-renders in non-message-consuming components.
 */

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

// Mock shared models
vi.mock('@shared/models', () => ({
  safeParseWsEvent: (data: unknown) => {
    const d = data as { type?: string };
    if (d && typeof d.type === 'string' && d.type.includes('.')) {
      return { success: true, data: d };
    }
    return { success: false };
  },
}));

// ---------------------------------------------------------------------------
// MockWebSocket
// ---------------------------------------------------------------------------

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];

  readyState = MockWebSocket.CONNECTING;
  url: string;
  onopen: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  send = vi.fn();
  close = vi.fn();
  addEventListener = vi.fn();
  removeEventListener = vi.fn();

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  simulateOpen(): void {
    this.readyState = MockWebSocket.OPEN;
    if (this.onopen) this.onopen(new Event('open'));
  }

  simulateMessage(data: string | Record<string, unknown>): void {
    const raw = typeof data === 'string' ? data : JSON.stringify(data);
    if (this.onmessage) {
      this.onmessage(new MessageEvent('message', { data: raw }));
    }
  }

  static latest(): MockWebSocket {
    return MockWebSocket.instances[MockWebSocket.instances.length - 1];
  }

  static reset(): void {
    MockWebSocket.instances = [];
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('WebSocket external store render performance', () => {
  beforeEach(() => {
    MockWebSocket.reset();
    vi.stubGlobal('WebSocket', MockWebSocket);
    vi.stubEnv('VITE_IS_PLATFORM', 'false');
    localStorage.setItem('auth-token', 'test-token');
    vi.resetModules();
  });

  afterEach(async () => {
    const { _resetWsMessages } = await import('@/utils/websocket');
    _resetWsMessages();
    MockWebSocket.reset();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    localStorage.clear();
  });

  it('useWsMessages re-renders on each new message', async () => {
    const { useWebSocket, useWsMessages } = await import('@/utils/websocket');
    let _wsRenderCount = 0;
    let msgRenderCount = 0;

    // Track renders separately for connection vs messages
    const { result } = renderHook(() => {
      const wsData = useWebSocket();
      _wsRenderCount++;
      const messages = useWsMessages();
      msgRenderCount++;
      return { ...wsData, messages };
    });

    await act(async () => {
      MockWebSocket.latest().simulateOpen();
    });

    const renderCountAfterConnect = msgRenderCount;

    // Send 100 messages
    for (let i = 0; i < 100; i++) {
      await act(async () => {
        MockWebSocket.latest().simulateMessage({
          type: 'session.status',
          sessionId: `session-${i}`,
          status: 'running',
        });
      });
    }

    expect(result.current.messages.length).toBe(100);

    // Verify message renders happened for each message
    const messageRenders = msgRenderCount - renderCountAfterConnect;
    expect(messageRenders).toBeGreaterThanOrEqual(100);
  });

  it('useWebSocket (without messages) does not re-render on new messages', async () => {
    const { useWebSocket, useWsMessages } = await import('@/utils/websocket');
    let wsOnlyRenderCount = 0;

    // Separate hook that only uses ws connection (no messages)
    const { result: wsResult } = renderHook(() => {
      wsOnlyRenderCount++;
      return useWebSocket();
    });

    // Also subscribe to messages separately to drive them
    const { result: msgResult } = renderHook(() => useWsMessages());

    await act(async () => {
      MockWebSocket.latest().simulateOpen();
    });

    const renderCountAfterConnect = wsOnlyRenderCount;

    // Send 50 messages
    for (let i = 0; i < 50; i++) {
      await act(async () => {
        MockWebSocket.latest().simulateMessage({
          type: 'session.status',
          sessionId: `session-${i}`,
          status: 'running',
        });
      });
    }

    expect(msgResult.current.length).toBe(50);

    // The ws-only hook should NOT have re-rendered for messages
    const wsOnlyRenders = wsOnlyRenderCount - renderCountAfterConnect;
    expect(wsOnlyRenders).toBeLessThan(5);
    expect(wsResult.current.isConnected).toBe(true);
  });
});
