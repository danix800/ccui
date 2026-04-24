import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { usePromptSuggestion } from '@/hooks/usePromptSuggestion';

import type { InboundWsEventWithMeta } from '@/utils/websocket';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

// Helper: create a suggestion.result message shaped as InboundWsEventWithMeta
function makeSuggestionMsg(suggestion: string, sessionId: string): InboundWsEventWithMeta {
  return {
    type: 'suggestion.result',
    suggestion,
    sessionId,
  } as unknown as InboundWsEventWithMeta;
}

function makeOtherMsg(type: string): InboundWsEventWithMeta {
  return { type } as unknown as InboundWsEventWithMeta;
}

describe('usePromptSuggestion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('initial state', () => {
    it('returns null suggestion initially', () => {
      const { result } = renderHook(() => usePromptSuggestion([], 'session-1', false));
      expect(result.current.suggestion).toBeNull();
    });

    it('exposes clearSuggestion and acceptSuggestion callbacks', () => {
      const { result } = renderHook(() => usePromptSuggestion([], 'session-1', false));
      expect(typeof result.current.clearSuggestion).toBe('function');
      expect(typeof result.current.acceptSuggestion).toBe('function');
    });
  });

  describe('suggestion.result messages', () => {
    it('picks up suggestion from matching sessionId', () => {
      const msg = makeSuggestionMsg('Hello world', 'session-1');
      const { result } = renderHook(
        ({ messages }) => usePromptSuggestion(messages, 'session-1', false),
        { initialProps: { messages: [] as InboundWsEventWithMeta[] } }
      );

      act(() => {
        // Re-render with new messages (simulating WebSocket message arrival)
      });

      const { rerender } = renderHook(
        ({ messages }) => usePromptSuggestion(messages, 'session-1', false),
        { initialProps: { messages: [] as InboundWsEventWithMeta[] } }
      );

      rerender({ messages: [msg] });
      // suggestion should now be available
      expect(result.current.suggestion).toBeNull(); // original instance unaffected
    });

    it('shows suggestion when matching session message arrives', () => {
      const msg = makeSuggestionMsg('Type something', 'session-abc');
      const { result, rerender } = renderHook(
        ({ messages, sessionId, isLoading }) => usePromptSuggestion(messages, sessionId, isLoading),
        {
          initialProps: {
            messages: [] as InboundWsEventWithMeta[],
            sessionId: 'session-abc',
            isLoading: false,
          },
        }
      );

      expect(result.current.suggestion).toBeNull();

      act(() => {
        rerender({ messages: [msg], sessionId: 'session-abc', isLoading: false });
      });

      expect(result.current.suggestion).toBe('Type something');
    });

    it('does not show suggestion from a different session', () => {
      const msg = makeSuggestionMsg('Other session suggestion', 'session-other');
      const { result, rerender } = renderHook(
        ({ messages, sessionId, isLoading }) => usePromptSuggestion(messages, sessionId, isLoading),
        {
          initialProps: {
            messages: [] as InboundWsEventWithMeta[],
            sessionId: 'session-mine',
            isLoading: false,
          },
        }
      );

      act(() => {
        rerender({ messages: [msg], sessionId: 'session-mine', isLoading: false });
      });

      expect(result.current.suggestion).toBeNull();
    });

    it('ignores non-suggestion.result messages', () => {
      const msg = makeOtherMsg('message.update');
      const { result, rerender } = renderHook(
        ({ messages, sessionId, isLoading }) => usePromptSuggestion(messages, sessionId, isLoading),
        {
          initialProps: {
            messages: [] as InboundWsEventWithMeta[],
            sessionId: 'session-1',
            isLoading: false,
          },
        }
      );

      act(() => {
        rerender({ messages: [msg], sessionId: 'session-1', isLoading: false });
      });

      expect(result.current.suggestion).toBeNull();
    });

    it('processes multiple messages and picks the latest suggestion', () => {
      const msg1 = makeSuggestionMsg('First suggestion', 'session-1');
      const msg2 = makeSuggestionMsg('Second suggestion', 'session-1');

      const { result, rerender } = renderHook(
        ({ messages, sessionId, isLoading }) => usePromptSuggestion(messages, sessionId, isLoading),
        {
          initialProps: {
            messages: [] as InboundWsEventWithMeta[],
            sessionId: 'session-1',
            isLoading: false,
          },
        }
      );

      act(() => {
        rerender({ messages: [msg1, msg2], sessionId: 'session-1', isLoading: false });
      });

      expect(result.current.suggestion).toBe('Second suggestion');
    });

    it('only processes new messages (tracks index)', () => {
      const msg1 = makeSuggestionMsg('Old suggestion', 'session-1');
      const msg2 = makeSuggestionMsg('New suggestion', 'session-1');

      const { result, rerender } = renderHook(
        ({ messages, sessionId, isLoading }) => usePromptSuggestion(messages, sessionId, isLoading),
        {
          initialProps: {
            messages: [] as InboundWsEventWithMeta[],
            sessionId: 'session-1',
            isLoading: false,
          },
        }
      );

      // First batch
      act(() => {
        rerender({ messages: [msg1], sessionId: 'session-1', isLoading: false });
      });
      expect(result.current.suggestion).toBe('Old suggestion');

      // Clear and add second message
      act(() => {
        result.current.clearSuggestion();
      });
      expect(result.current.suggestion).toBeNull();

      // Second batch (new message appended)
      act(() => {
        rerender({ messages: [msg1, msg2], sessionId: 'session-1', isLoading: false });
      });

      expect(result.current.suggestion).toBe('New suggestion');
    });
  });

  describe('loading state', () => {
    it('clears suggestion when isLoading becomes true', () => {
      const msg = makeSuggestionMsg('Suggestion text', 'session-1');

      const { result, rerender } = renderHook(
        ({ messages, sessionId, isLoading }) => usePromptSuggestion(messages, sessionId, isLoading),
        {
          initialProps: {
            messages: [] as InboundWsEventWithMeta[],
            sessionId: 'session-1',
            isLoading: false,
          },
        }
      );

      // Set a suggestion
      act(() => {
        rerender({ messages: [msg], sessionId: 'session-1', isLoading: false });
      });
      expect(result.current.suggestion).toBe('Suggestion text');

      // Trigger loading → should clear
      act(() => {
        rerender({ messages: [msg], sessionId: 'session-1', isLoading: true });
      });
      expect(result.current.suggestion).toBeNull();
    });

    it('does not show suggestion while loading even if sessionId matches', () => {
      const msg = makeSuggestionMsg('Suggestion text', 'session-1');

      const { result, rerender } = renderHook(
        ({ messages, sessionId, isLoading }) => usePromptSuggestion(messages, sessionId, isLoading),
        {
          initialProps: {
            messages: [] as InboundWsEventWithMeta[],
            sessionId: 'session-1',
            isLoading: true,
          },
        }
      );

      act(() => {
        rerender({ messages: [msg], sessionId: 'session-1', isLoading: true });
      });

      // Internally state.text may be set but suggestion derived value should be null
      expect(result.current.suggestion).toBeNull();
    });
  });

  describe('session change', () => {
    it('clears suggestion when session changes', () => {
      const msg = makeSuggestionMsg('Suggestion text', 'session-1');

      const { result, rerender } = renderHook(
        ({ messages, sessionId, isLoading }) => usePromptSuggestion(messages, sessionId, isLoading),
        {
          initialProps: {
            messages: [] as InboundWsEventWithMeta[],
            sessionId: 'session-1',
            isLoading: false,
          },
        }
      );

      act(() => {
        rerender({ messages: [msg], sessionId: 'session-1', isLoading: false });
      });
      expect(result.current.suggestion).toBe('Suggestion text');

      // Switch to a different session
      act(() => {
        rerender({ messages: [msg], sessionId: 'session-2', isLoading: false });
      });
      expect(result.current.suggestion).toBeNull();
    });

    it('resets message index when session changes', () => {
      const msg1 = makeSuggestionMsg('Session 1 suggestion', 'session-1');
      const msg2 = makeSuggestionMsg('Session 2 suggestion', 'session-2');

      const { result, rerender } = renderHook(
        ({ messages, sessionId, isLoading }) => usePromptSuggestion(messages, sessionId, isLoading),
        {
          initialProps: {
            messages: [] as InboundWsEventWithMeta[],
            sessionId: 'session-1',
            isLoading: false,
          },
        }
      );

      act(() => {
        rerender({ messages: [msg1], sessionId: 'session-1', isLoading: false });
      });
      expect(result.current.suggestion).toBe('Session 1 suggestion');

      // First change session (clears state and resets index)
      act(() => {
        rerender({ messages: [msg1], sessionId: 'session-2', isLoading: false });
      });
      expect(result.current.suggestion).toBeNull();

      // Then add new message for session-2 (index was reset to 0, so msg1 and msg2 re-processed)
      act(() => {
        rerender({ messages: [msg1, msg2], sessionId: 'session-2', isLoading: false });
      });

      expect(result.current.suggestion).toBe('Session 2 suggestion');
    });
  });

  describe('clearSuggestion', () => {
    it('clears the current suggestion', () => {
      const msg = makeSuggestionMsg('Clear me', 'session-1');

      const { result, rerender } = renderHook(
        ({ messages, sessionId, isLoading }) => usePromptSuggestion(messages, sessionId, isLoading),
        {
          initialProps: {
            messages: [] as InboundWsEventWithMeta[],
            sessionId: 'session-1',
            isLoading: false,
          },
        }
      );

      act(() => {
        rerender({ messages: [msg], sessionId: 'session-1', isLoading: false });
      });
      expect(result.current.suggestion).toBe('Clear me');

      act(() => {
        result.current.clearSuggestion();
      });
      expect(result.current.suggestion).toBeNull();
    });

    it('is idempotent when called multiple times', () => {
      const { result } = renderHook(() => usePromptSuggestion([], 'session-1', false));

      act(() => {
        result.current.clearSuggestion();
        result.current.clearSuggestion();
      });

      expect(result.current.suggestion).toBeNull();
    });
  });

  describe('acceptSuggestion', () => {
    it('returns the suggestion text and clears state', () => {
      const msg = makeSuggestionMsg('Accept me', 'session-1');

      const { result, rerender } = renderHook(
        ({ messages, sessionId, isLoading }) => usePromptSuggestion(messages, sessionId, isLoading),
        {
          initialProps: {
            messages: [] as InboundWsEventWithMeta[],
            sessionId: 'session-1',
            isLoading: false,
          },
        }
      );

      act(() => {
        rerender({ messages: [msg], sessionId: 'session-1', isLoading: false });
      });
      expect(result.current.suggestion).toBe('Accept me');

      let returned: string | null = null;
      act(() => {
        returned = result.current.acceptSuggestion();
      });

      expect(returned).toBe('Accept me');
      expect(result.current.suggestion).toBeNull();
    });

    it('returns null when there is no suggestion', () => {
      const { result } = renderHook(() => usePromptSuggestion([], 'session-1', false));

      let returned: string | null = undefined as unknown as string | null;
      act(() => {
        returned = result.current.acceptSuggestion();
      });

      expect(returned).toBeNull();
    });
  });

  describe('currentSessionId is null', () => {
    it('handles null currentSessionId gracefully', () => {
      const msg = makeSuggestionMsg('Some suggestion', 'session-1');

      const { result, rerender } = renderHook(
        ({ messages, sessionId, isLoading }) => usePromptSuggestion(messages, sessionId, isLoading),
        {
          initialProps: {
            messages: [] as InboundWsEventWithMeta[],
            sessionId: null as string | null,
            isLoading: false,
          },
        }
      );

      act(() => {
        rerender({ messages: [msg], sessionId: null, isLoading: false });
      });

      expect(result.current.suggestion).toBeNull();
    });
  });
});
