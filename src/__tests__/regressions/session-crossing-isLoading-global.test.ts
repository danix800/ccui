import { describe, it, expect, vi } from 'vitest';

import { handleWsEvent } from '@/handlers/messageHandlers/contractEventHandler';

import type { MessageHandlerDeps } from '@/types/messageHandlers';
import type { WsEvent } from '@shared/models';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

function makeDeps(overrides: Partial<MessageHandlerDeps> = {}): MessageHandlerDeps {
  return {
    setChatMessages: vi.fn(),
    setIsLoading: vi.fn(),
    setCanAbortSession: vi.fn(),
    setClaudeStatus: vi.fn(),
    setIsCompacting: vi.fn(),
    setCurrentSessionId: vi.fn(),
    setIsSystemSessionChange: vi.fn(),
    setTokenBudget: vi.fn(),
    setStreamingMessage: vi.fn(),
    setStreamingThinking: vi.fn(),
    setPendingPermissionRequests: vi.fn(),
    setShowPermissionBanner: vi.fn(),
    currentSessionId: null,
    activeViewSessionId: 'session-A',
    isLoading: false,
    autoReloadOnExternal: false,
    chatMessages: [],
    selectedProject: null,
    provider: 'claude',
    pendingViewSessionRef: { current: null },
    isSystemSessionChangeRef: { current: false },
    streamBufferRef: { current: '' },
    streamTimerRef: { current: null },
    scrollContainerRef: { current: null },
    authenticatedFetch: vi.fn(),
    decodeHtmlEntities: vi.fn((t: string) => t),
    safeJsonParse: vi.fn((t: string) => JSON.parse(t)),
    loadSessionMessages: vi.fn(),
    loadCursorSessionMessages: vi.fn(),
    autoScrollToBottom: false,
    isNearBottom: vi.fn(() => false),
    scrollToBottom: vi.fn(),
    ...overrides,
  };
}

/**
 * Regression: session.status events from session B must NOT update
 * isLoading / canAbortSession when the user is viewing session A.
 *
 * Before fix: setIsLoading was called for ALL session.status events
 * regardless of which session emitted them, causing a stopped session
 * to appear active because another session was still processing.
 */
describe('session-crossing: handleSessionStatus must not update global state for non-active sessions', () => {
  it('should NOT call setIsLoading when event.sessionId differs from activeViewSessionId', () => {
    const deps = makeDeps({ activeViewSessionId: 'session-A' });

    const event: WsEvent = {
      type: 'session.status',
      sessionId: 'session-B',
      isProcessing: true,
      provider: 'claude',
    } as WsEvent & { type: 'session.status' };

    handleWsEvent(event, deps);

    // setIsLoading should NOT be called for a different session
    expect(deps.setIsLoading).not.toHaveBeenCalled();
    expect(deps.setCanAbortSession).not.toHaveBeenCalled();
  });

  it('SHOULD call setIsLoading when event.sessionId matches activeViewSessionId', () => {
    const deps = makeDeps({ activeViewSessionId: 'session-A' });

    const event: WsEvent = {
      type: 'session.status',
      sessionId: 'session-A',
      isProcessing: true,
      provider: 'claude',
    } as WsEvent & { type: 'session.status' };

    handleWsEvent(event, deps);

    expect(deps.setIsLoading).toHaveBeenCalledWith(true);
    expect(deps.setCanAbortSession).toHaveBeenCalledWith(true);
  });

  it('SHOULD call setIsLoading when event has no sessionId (global event)', () => {
    const deps = makeDeps({ activeViewSessionId: 'session-A' });

    const event: WsEvent = {
      type: 'session.status',
      isProcessing: false,
      provider: 'claude',
    } as WsEvent & { type: 'session.status' };

    handleWsEvent(event, deps);

    expect(deps.setIsLoading).toHaveBeenCalledWith(false);
  });

  it('SHOULD call setIsLoading when no activeViewSessionId is set', () => {
    const deps = makeDeps({ activeViewSessionId: null });

    const event: WsEvent = {
      type: 'session.status',
      sessionId: 'session-B',
      isProcessing: true,
      provider: 'claude',
    } as WsEvent & { type: 'session.status' };

    handleWsEvent(event, deps);

    expect(deps.setIsLoading).toHaveBeenCalledWith(true);
  });
});
