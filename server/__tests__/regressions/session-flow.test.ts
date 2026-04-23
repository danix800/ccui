import { jest } from '@jest/globals';

// Polyfill localStorage for frontend code running in Jest
if (typeof globalThis.localStorage === 'undefined') {
  (globalThis as any).localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
  };
}

// Mock the frontend logger to avoid import.meta.env.DEV access
const noopLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};
jest.unstable_mockModule('@/utils/logger', () => ({
  createLogger: () => noopLogger,
}));

// Dynamic imports after mock registration (ESM requirement)
const { createMessageHandler } = await import('@/handlers/messageHandlers');
const { hasActiveSession, isUpdateAdditive } = await import('@/utils/projectUpdateStrategy');

import type { MessageHandlerDeps } from '@/types/messageHandlers';

function createSessionStorageMock() {
  const store = new Map<string, string>();
  return {
    getItem: jest.fn((key: string) => store.get(key) ?? null),
    setItem: jest.fn((key: string, value: string) => {
      store.set(key, value);
    }),
    removeItem: jest.fn((key: string) => {
      store.delete(key);
    }),
    clear: jest.fn(() => {
      store.clear();
    }),
  };
}

function createDeps(overrides: Partial<MessageHandlerDeps> = {}): MessageHandlerDeps {
  const sessionStorageMock = createSessionStorageMock();
  (globalThis as any).sessionStorage = sessionStorageMock;
  (globalThis as any).window = { refreshProjects: jest.fn() };

  // Minimal stateful mock for pending permission requests
  let pendingPermissionRequests: any[] = [];

  const deps: MessageHandlerDeps = {
    setChatMessages: jest.fn(),
    setIsLoading: jest.fn(),
    setCanAbortSession: jest.fn(),
    setClaudeStatus: jest.fn(),
    setIsCompacting: jest.fn(),
    setCurrentSessionId: jest.fn(),
    setIsSystemSessionChange: jest.fn(),
    setTokenBudget: jest.fn(),
    setStreamingMessage: jest.fn(),
    setStreamingThinking: jest.fn(),
    setPendingPermissionRequests: jest.fn((updater) => {
      pendingPermissionRequests = (updater as any)(pendingPermissionRequests as any) as any;
      return pendingPermissionRequests as any;
    }),
    setShowPermissionBanner: jest.fn(),

    currentSessionId: null,
    activeViewSessionId: null,
    isLoading: false,
    autoReloadOnExternal: false,
    chatMessages: [],
    selectedProject: null,
    provider: 'claude',
    activeSessions: new Set<string>(),
    selectedSession: null,

    pendingViewSessionRef: { current: { sessionId: undefined } },
    isSystemSessionChangeRef: { current: false },
    streamBufferRef: { current: '' },
    streamTimerRef: { current: null },
    scrollContainerRef: { current: null },

    authenticatedFetch: jest.fn(async () => new Response()),
    decodeHtmlEntities: jest.fn((t: string) => t),
    safeJsonParse: jest.fn((t: string) => t),
    loadSessionMessages: jest.fn(async () => []),
    loadCursorSessionMessages: jest.fn(async () => []),
    autoScrollToBottom: false,
    isNearBottom: jest.fn(() => true),
    scrollToBottom: jest.fn(),

    ...overrides,
  };

  return deps;
}

describe('Regression: new session flow (v1-baseline alignment)', () => {
  test('session.created adopts real sessionId, navigates, and replaces temp id', () => {
    const deps = createDeps({
      currentSessionId: 'new-session-1',
      pendingViewSessionRef: { current: 'new-session-1' as any }, // historical bug shape
      onNavigateToSession: jest.fn(),
      onReplaceTemporarySession: jest.fn(),
    });

    const handler = createMessageHandler(deps);

    expect(() =>
      handler({
        type: 'session.created',
        sessionId: 'session-123',
        timestamp: Date.now(),
      } as any)
    ).not.toThrow();

    expect((globalThis as any).sessionStorage.setItem).toHaveBeenCalledWith(
      'pendingSessionId',
      'session-123'
    );
    expect(deps.setCurrentSessionId).toHaveBeenCalledWith('session-123');
    expect(deps.onNavigateToSession).toHaveBeenCalledWith('session-123');
    expect(deps.onReplaceTemporarySession).toHaveBeenCalledWith('new-session-1', 'session-123');
  });

  test('permission.request is stored for banner rendering', () => {
    const deps = createDeps({
      setPendingPermissionRequests: jest.fn(),
    });

    // Replace setter with a small stateful impl so we can assert the resulting list.
    let state: any[] = [];
    deps.setPendingPermissionRequests = ((updater: any) => {
      state = updater(state);
    }) as any;

    const handler = createMessageHandler(deps);
    handler({
      type: 'permission.request',
      sessionId: 'session-123',
      requestId: 'req-1',
      toolName: 'Bash',
      input: { command: 'echo hello' },
      timestamp: Date.now(),
    } as any);

    expect(state).toEqual([
      expect.objectContaining({
        requestId: 'req-1',
        sessionId: 'session-123',
        toolName: 'Bash',
        input: { command: 'echo hello' },
      }),
    ]);
  });
});

describe('Regression: session.created must not hijack established app- sessions', () => {
  test('session.created from another client (AI Master) does NOT navigate when viewing established app- session', () => {
    // Simulate: user is viewing an existing session with an app- prefixed ID.
    // AI Master creates a new session via MCP, which broadcasts session.created to all clients.
    // The frontend should NOT navigate away from the user's current session.
    const deps = createDeps({
      currentSessionId: 'app-existing-session-uuid',
      activeViewSessionId: 'app-existing-session-uuid',
      pendingViewSessionRef: { current: null },
      onNavigateToSession: jest.fn(),
      onReplaceTemporarySession: jest.fn(),
    });

    const handler = createMessageHandler(deps);

    handler({
      type: 'session.created',
      sessionId: 'app-new-session-from-ai-master',
      timestamp: Date.now(),
    } as any);

    // The handler must NOT navigate to the new session
    expect(deps.onNavigateToSession).not.toHaveBeenCalled();
    // The handler must NOT change the current session ID
    expect(deps.setCurrentSessionId).not.toHaveBeenCalled();
    // The handler must NOT mark a system session change
    expect(deps.setIsSystemSessionChange).not.toHaveBeenCalled();
  });

  test('session.created DOES navigate when current session is a new-session- temp ID', () => {
    // This is the legitimate case: user just sent a first message, got a temp new-session- ID,
    // and the backend responds with the real session ID.
    const deps = createDeps({
      currentSessionId: 'new-session-1',
      pendingViewSessionRef: { current: { sessionId: 'new-session-1' } as any },
      onNavigateToSession: jest.fn(),
      onReplaceTemporarySession: jest.fn(),
    });

    const handler = createMessageHandler(deps);

    handler({
      type: 'session.created',
      sessionId: 'real-session-uuid',
      timestamp: Date.now(),
    } as any);

    // SHOULD navigate for new-session- temp IDs
    expect(deps.onNavigateToSession).toHaveBeenCalledWith('real-session-uuid');
    expect(deps.setCurrentSessionId).toHaveBeenCalledWith('real-session-uuid');
  });

  test('session.created DOES navigate when pendingAppSessionId matches event', () => {
    // This is the legitimate case: user sent first message in new session,
    // pendingAppSessionId was set in sessionStorage, and the backend confirms with same ID.
    const deps = createDeps({
      currentSessionId: 'app-pending-123',
      pendingViewSessionRef: { current: { sessionId: 'app-pending-123' } as any },
      onNavigateToSession: jest.fn(),
      onReplaceTemporarySession: jest.fn(),
    });

    // Set pendingAppSessionId AFTER createDeps (which resets sessionStorage)
    (globalThis as any).sessionStorage.setItem('pendingAppSessionId', 'app-pending-123');

    const handler = createMessageHandler(deps);

    handler({
      type: 'session.created',
      sessionId: 'app-pending-123',
      providerSessionId: 'provider-uuid-abc',
      timestamp: Date.now(),
    } as any);

    // SHOULD process since this client initiated this session
    expect(deps.setCurrentSessionId).toHaveBeenCalledWith('app-pending-123');
  });
});

describe('Regression: session protection additive updates', () => {
  test('isUpdateAdditive supports selectedSession.id (not only session_id)', () => {
    const currentProjects: any[] = [
      {
        name: 'p1',
        sessions: [{ id: 's1', title: 't', created_at: 1, updated_at: 2 }],
      },
    ];
    const updatedProjects: any[] = [
      {
        name: 'p1',
        sessions: [
          { id: 's1', title: 't', created_at: 1, updated_at: 2 },
          { id: 's2', title: 'new', created_at: 3, updated_at: 3 },
        ],
      },
    ];

    expect(
      isUpdateAdditive(
        currentProjects as any,
        updatedProjects as any,
        { name: 'p1' } as any,
        {
          id: 's1',
        } as any
      )
    ).toBe(true);
  });

  test('isUpdateAdditive blocks updates that modify the selected session', () => {
    const currentProjects: any[] = [
      {
        name: 'p1',
        sessions: [{ id: 's1', title: 't', created_at: 1, updated_at: 2 }],
      },
    ];
    const updatedProjects: any[] = [
      {
        name: 'p1',
        sessions: [{ id: 's1', title: 't', created_at: 1, updated_at: 999 }],
      },
    ];

    expect(
      isUpdateAdditive(
        currentProjects as any,
        updatedProjects as any,
        { name: 'p1' } as any,
        {
          id: 's1',
        } as any
      )
    ).toBe(false);
  });

  test('hasActiveSession supports selectedSession.id', () => {
    const activeSessions = new Set<string>(['s1']);
    expect(hasActiveSession({ id: 's1' } as any, activeSessions)).toBe(true);
  });
});
