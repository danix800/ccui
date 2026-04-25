import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mock logger to suppress noise in tests
vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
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

  private listeners: Record<string, Array<(event: Event) => void>> = {};

  send = vi.fn();
  close = vi.fn(() => {
    this.readyState = MockWebSocket.CLOSED;
  });

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  static reset(): void {
    MockWebSocket.instances = [];
  }

  /** Get the most recently created instance */
  static latest(): MockWebSocket {
    return MockWebSocket.instances[MockWebSocket.instances.length - 1];
  }

  addEventListener(type: string, handler: (event: Event) => void): void {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(handler);
  }

  removeEventListener(type: string, handler: (event: Event) => void): void {
    if (this.listeners[type]) {
      this.listeners[type] = this.listeners[type].filter((h) => h !== handler);
    }
  }

  // ── Simulation helpers ──────────────────────────────────────────────────

  simulateOpen(): void {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.(new Event('open'));
  }

  simulateClose(): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.(new CloseEvent('close'));
  }

  simulateError(error: Event = new Event('error')): void {
    this.onerror?.(error);
  }

  simulateMessage(data: string): void {
    const event = new MessageEvent('message', { data });
    this.onmessage?.(event);
    (this.listeners['message'] ?? []).forEach((h) => h(event as unknown as Event));
  }
}

// ---------------------------------------------------------------------------
// Helper: valid WsEvent payload that will pass safeParseWsEvent
// ---------------------------------------------------------------------------

function makeProjectsUpdatedPayload(): string {
  return JSON.stringify({ type: 'projects.updated' });
}

function makeSessionStatusPayload(): string {
  return JSON.stringify({
    type: 'session.status',
    provider: 'claude',
    isProcessing: false,
  });
}

// ---------------------------------------------------------------------------
// getWebSocketConnection
// Uses vi.resetModules() per test to guarantee a fresh globalWebSocketConnection.
// ---------------------------------------------------------------------------

describe('getWebSocketConnection', () => {
  beforeEach(() => {
    vi.resetModules();
    MockWebSocket.reset();
    vi.stubGlobal('WebSocket', MockWebSocket);
    localStorage.clear();
  });

  afterEach(() => {
    // Mark all mock sockets as CLOSED so module-level global is invalidated
    MockWebSocket.instances.forEach((ws) => {
      ws.readyState = MockWebSocket.CLOSED;
    });
    MockWebSocket.reset();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    localStorage.clear();
  });

  it('rejects immediately when no auth token in non-platform mode', async () => {
    vi.stubEnv('VITE_IS_PLATFORM', 'false');
    const { getWebSocketConnection } = await import('@/utils/websocket');
    await expect(getWebSocketConnection()).rejects.toThrow('No authentication token found');
  });

  it('creates a new WebSocket connection with token in URL', async () => {
    vi.stubEnv('VITE_IS_PLATFORM', 'false');
    localStorage.setItem('auth-token', 'test-token-abc');
    const { getWebSocketConnection } = await import('@/utils/websocket');

    const promise = getWebSocketConnection();
    expect(MockWebSocket.instances).toHaveLength(1);

    const ws = MockWebSocket.latest();
    expect(ws.url).toContain('token=test-token-abc');

    ws.simulateOpen();
    const conn = await promise;
    expect(conn).toBe(ws);
  });

  it('URI-encodes the auth token in the WebSocket URL', async () => {
    vi.stubEnv('VITE_IS_PLATFORM', 'false');
    localStorage.setItem('auth-token', 'tok with spaces&chars');
    const { getWebSocketConnection } = await import('@/utils/websocket');

    const promise = getWebSocketConnection();
    const ws = MockWebSocket.latest();
    expect(ws.url).toContain(encodeURIComponent('tok with spaces&chars'));

    ws.simulateOpen();
    await promise;
  });

  it('rejects when the WebSocket emits an error before opening', async () => {
    vi.stubEnv('VITE_IS_PLATFORM', 'false');
    localStorage.setItem('auth-token', 'test-token');
    const { getWebSocketConnection } = await import('@/utils/websocket');

    const promise = getWebSocketConnection();
    const ws = MockWebSocket.latest();
    const mockError = new Event('error');
    ws.simulateError(mockError);

    await expect(promise).rejects.toBe(mockError);
  });

  it('attaches an onMessage helper to the resolved connection', async () => {
    vi.stubEnv('VITE_IS_PLATFORM', 'false');
    localStorage.setItem('auth-token', 'test-token');
    const { getWebSocketConnection } = await import('@/utils/websocket');

    const promise = getWebSocketConnection();
    MockWebSocket.latest().simulateOpen();
    const conn = await promise;

    expect(typeof conn.onMessage).toBe('function');
  });

  it('attaches a sendMessage helper to the resolved connection', async () => {
    vi.stubEnv('VITE_IS_PLATFORM', 'false');
    localStorage.setItem('auth-token', 'test-token');
    const { getWebSocketConnection } = await import('@/utils/websocket');

    const promise = getWebSocketConnection();
    MockWebSocket.latest().simulateOpen();
    const conn = await promise;

    expect(typeof conn.sendMessage).toBe('function');
  });

  it('sendMessage helper sends JSON when socket is OPEN', async () => {
    vi.stubEnv('VITE_IS_PLATFORM', 'false');
    localStorage.setItem('auth-token', 'test-token');
    const { getWebSocketConnection } = await import('@/utils/websocket');

    const promise = getWebSocketConnection();
    const ws = MockWebSocket.latest();
    ws.simulateOpen();
    const conn = await promise;

    const command = { type: 'ping' } as unknown as Parameters<
      NonNullable<typeof conn.sendMessage>
    >[0];
    conn.sendMessage!(command);
    expect(ws.send).toHaveBeenCalledWith(JSON.stringify(command));
  });

  it('sendMessage helper silently drops messages when socket is not OPEN', async () => {
    vi.stubEnv('VITE_IS_PLATFORM', 'false');
    localStorage.setItem('auth-token', 'test-token');
    const { getWebSocketConnection } = await import('@/utils/websocket');

    const promise = getWebSocketConnection();
    const ws = MockWebSocket.latest();
    ws.simulateOpen();
    const conn = await promise;

    // Close the socket
    ws.readyState = MockWebSocket.CLOSED;

    const command = { type: 'ping' } as unknown as Parameters<
      NonNullable<typeof conn.sendMessage>
    >[0];
    conn.sendMessage!(command);
    expect(ws.send).not.toHaveBeenCalled();
  });

  it('onMessage helper registers and returns a cleanup function', async () => {
    vi.stubEnv('VITE_IS_PLATFORM', 'false');
    localStorage.setItem('auth-token', 'test-token');
    const { getWebSocketConnection } = await import('@/utils/websocket');

    const promise = getWebSocketConnection();
    const ws = MockWebSocket.latest();
    ws.simulateOpen();
    const conn = await promise;

    const handler = vi.fn();
    const cleanup = conn.onMessage!(handler);
    expect(typeof cleanup).toBe('function');

    // Handler should receive messages
    ws.simulateMessage('{"type":"projects.updated"}');
    expect(handler).toHaveBeenCalledTimes(1);

    // After cleanup the handler should not receive further messages
    cleanup();
    ws.simulateMessage('{"type":"projects.updated"}');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('returns the existing open connection on a second call', async () => {
    vi.stubEnv('VITE_IS_PLATFORM', 'false');
    localStorage.setItem('auth-token', 'test-token');
    const { getWebSocketConnection } = await import('@/utils/websocket');

    // First call
    const p1 = getWebSocketConnection();
    MockWebSocket.latest().simulateOpen();
    const conn1 = await p1;

    // Second call – should return the same instance without creating a new WebSocket
    const conn2 = await getWebSocketConnection();
    expect(conn2).toBe(conn1);
    expect(MockWebSocket.instances).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// useWebSocket hook
// ---------------------------------------------------------------------------

describe('useWebSocket', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    MockWebSocket.reset();
    vi.stubGlobal('WebSocket', MockWebSocket);
    localStorage.setItem('auth-token', 'test-token');
  });

  afterEach(async () => {
    // Reset external message store between tests
    const { _resetWsMessages } = await import('@/utils/websocket');
    _resetWsMessages();
    vi.useRealTimers();
    MockWebSocket.instances.forEach((ws) => {
      ws.readyState = MockWebSocket.CLOSED;
    });
    MockWebSocket.reset();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    localStorage.clear();
  });

  it('starts with isConnected=false and empty messages', async () => {
    const { useWebSocket, useWsMessages } = await import('@/utils/websocket');
    const { result } = renderHook(() => ({ ...useWebSocket(), messages: useWsMessages() }));

    expect(result.current.isConnected).toBe(false);
    expect(result.current.messages).toEqual([]);
    expect(result.current.ws).toBeNull();
  });

  it('sets isConnected=true and ws after socket opens', async () => {
    const { useWebSocket } = await import('@/utils/websocket');
    const { result } = renderHook(() => useWebSocket());

    await act(async () => {
      MockWebSocket.latest().simulateOpen();
    });

    expect(result.current.isConnected).toBe(true);
    expect(result.current.ws).not.toBeNull();
  });

  it('parses and stores valid WsEvent messages', async () => {
    const { useWebSocket, useWsMessages } = await import('@/utils/websocket');
    const { result } = renderHook(() => ({ ...useWebSocket(), messages: useWsMessages() }));

    await act(async () => {
      MockWebSocket.latest().simulateOpen();
      MockWebSocket.latest().simulateMessage(makeProjectsUpdatedPayload());
    });

    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0]).toMatchObject({ type: 'projects.updated' });
  });

  it('stores _receivedAt metadata on each message', async () => {
    const { useWebSocket, useWsMessages } = await import('@/utils/websocket');
    const { result } = renderHook(() => ({ ...useWebSocket(), messages: useWsMessages() }));

    await act(async () => {
      MockWebSocket.latest().simulateOpen();
      MockWebSocket.latest().simulateMessage(makeSessionStatusPayload());
    });

    expect(result.current.messages[0]).toHaveProperty('_receivedAt');
    expect(typeof result.current.messages[0]._receivedAt).toBe('number');
  });

  it('ignores messages with invalid JSON (no throw, no message added)', async () => {
    const { useWebSocket, useWsMessages } = await import('@/utils/websocket');
    const { result } = renderHook(() => ({ ...useWebSocket(), messages: useWsMessages() }));

    await act(async () => {
      MockWebSocket.latest().simulateOpen();
      MockWebSocket.latest().simulateMessage('not-valid-json');
    });

    expect(result.current.messages).toHaveLength(0);
  });

  it('ignores JSON messages that do not match WsEvent schema', async () => {
    const { useWebSocket, useWsMessages } = await import('@/utils/websocket');
    const { result } = renderHook(() => ({ ...useWebSocket(), messages: useWsMessages() }));

    await act(async () => {
      MockWebSocket.latest().simulateOpen();
      MockWebSocket.latest().simulateMessage('{"type":"unknown.event.type","data":1}');
    });

    expect(result.current.messages).toHaveLength(0);
  });

  it('sets isConnected=false and ws=null when socket closes', async () => {
    const { useWebSocket } = await import('@/utils/websocket');
    const { result } = renderHook(() => useWebSocket());

    await act(async () => {
      MockWebSocket.latest().simulateOpen();
    });
    expect(result.current.isConnected).toBe(true);

    await act(async () => {
      MockWebSocket.latest().simulateClose();
    });

    expect(result.current.isConnected).toBe(false);
    expect(result.current.ws).toBeNull();
  });

  it('schedules reconnection after 3 seconds when socket closes', async () => {
    const { useWebSocket } = await import('@/utils/websocket');
    renderHook(() => useWebSocket());

    const firstWs = MockWebSocket.latest();

    await act(async () => {
      firstWs.simulateOpen();
      firstWs.simulateClose();
    });

    expect(MockWebSocket.instances).toHaveLength(1);

    // Advance past the 3s reconnect delay
    await act(async () => {
      vi.advanceTimersByTime(3100);
    });

    // Should have created a second WebSocket
    expect(MockWebSocket.instances.length).toBeGreaterThan(1);
  });

  it('sendMessage sends serialised JSON when connected', async () => {
    const { useWebSocket } = await import('@/utils/websocket');
    const { result } = renderHook(() => useWebSocket());

    await act(async () => {
      MockWebSocket.latest().simulateOpen();
    });

    const mockWs = MockWebSocket.latest();
    const command = { type: 'send_message', sessionId: 'abc', content: 'hello' };

    act(() => {
      result.current.sendMessage(command as Parameters<typeof result.current.sendMessage>[0]);
    });

    expect(mockWs.send).toHaveBeenCalledWith(JSON.stringify(command));
  });

  it('sendMessage does not send when not connected', async () => {
    const { useWebSocket } = await import('@/utils/websocket');
    const { result } = renderHook(() => useWebSocket());

    // Do not open – isConnected remains false
    const command = { type: 'send_message' } as unknown as Parameters<
      typeof result.current.sendMessage
    >[0];

    act(() => {
      result.current.sendMessage(command);
    });

    expect(MockWebSocket.instances).toHaveLength(1);
    expect(MockWebSocket.latest().send).not.toHaveBeenCalled();
  });

  it('accumulates multiple messages in order', async () => {
    const { useWebSocket, useWsMessages } = await import('@/utils/websocket');
    const { result } = renderHook(() => ({ ...useWebSocket(), messages: useWsMessages() }));

    await act(async () => {
      MockWebSocket.latest().simulateOpen();
      MockWebSocket.latest().simulateMessage(makeProjectsUpdatedPayload());
      MockWebSocket.latest().simulateMessage(makeSessionStatusPayload());
    });

    expect(result.current.messages).toHaveLength(2);
    expect(result.current.messages[0].type).toBe('projects.updated');
    expect(result.current.messages[1].type).toBe('session.status');
  });

  it('cleans up socket and reconnect timer on unmount', async () => {
    const { useWebSocket } = await import('@/utils/websocket');
    const { unmount } = renderHook(() => useWebSocket());

    await act(async () => {
      MockWebSocket.latest().simulateOpen();
    });

    const ws = MockWebSocket.latest();
    unmount();

    expect(ws.close).toHaveBeenCalled();
  });

  it('retries connection after 1 second when token is missing initially', async () => {
    // Remove token – hook will wait 1s then retry
    localStorage.removeItem('auth-token');

    const { useWebSocket } = await import('@/utils/websocket');
    renderHook(() => useWebSocket());

    // No WebSocket should have been created yet
    expect(MockWebSocket.instances).toHaveLength(0);

    // Add token and advance timer so connect retries
    localStorage.setItem('auth-token', 'late-token');
    await act(async () => {
      vi.advanceTimersByTime(1100);
    });

    // Now a WebSocket should exist
    expect(MockWebSocket.instances.length).toBeGreaterThan(0);
  });
});
