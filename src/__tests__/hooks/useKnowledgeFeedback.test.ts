import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useKnowledgeFeedback } from '@/hooks/useKnowledgeFeedback';
import { authenticatedFetch } from '@/utils/api';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn(),
}));

const mockFetch = vi.mocked(authenticatedFetch);

const makeResponse = (data: unknown, ok = true) => ({
  ok,
  json: vi.fn().mockResolvedValue(data),
});

const sampleRef = {
  entry: {
    id: 'entry-001',
    content: 'Some knowledge',
    title: 'Test Entry',
    category: 'fact' as const,
    scope: 'global',
    projectId: null,
    branch: null,
    tags: [],
    confidence: 0.8,
    status: 'active' as const,
    sourceType: 'session',
    sourceId: null,
    useCount: 1,
    evidence: [],
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01',
    lastUsedAt: null,
    injectionCount: 0,
    dropCount: 0,
    lastInjectedAt: null,
    feedbackPositive: 0,
    feedbackNegative: 0,
  },
  refType: 'relevant',
  clientMessageId: null,
  createdAt: '2024-01-01',
  clearedAt: null,
};

describe('useKnowledgeFeedback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe('initial state', () => {
    it('has empty refs, loading=false, empty feedbackLoading', () => {
      const { result } = renderHook(() => useKnowledgeFeedback());

      expect(result.current.refs).toEqual([]);
      expect(result.current.loading).toBe(false);
      expect(result.current.feedbackLoading).toEqual({});
    });
  });

  describe('fetchSessionRefs', () => {
    it('fetches refs for a session', async () => {
      mockFetch.mockResolvedValue(makeResponse({ refs: [sampleRef] }) as unknown as Response);

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        await result.current.fetchSessionRefs('session-123');
      });

      expect(mockFetch).toHaveBeenCalledWith('/api/internal/knowledge/session-refs/session-123');
      expect(result.current.refs).toHaveLength(1);
      expect(result.current.refs[0].entry.id).toBe('entry-001');
    });

    it('loading is false after fetch completes', async () => {
      mockFetch.mockResolvedValue(makeResponse({ refs: [] }) as unknown as Response);

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        await result.current.fetchSessionRefs('session-123');
      });

      expect(result.current.loading).toBe(false);
    });

    it('handles non-ok response gracefully', async () => {
      mockFetch.mockResolvedValue(makeResponse({}, false) as unknown as Response);

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        await result.current.fetchSessionRefs('session-123');
      });

      expect(result.current.refs).toEqual([]);
      expect(result.current.loading).toBe(false);
    });

    it('handles missing refs in response (defaults to [])', async () => {
      mockFetch.mockResolvedValue(makeResponse({}) as unknown as Response);

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        await result.current.fetchSessionRefs('session-123');
      });

      expect(result.current.refs).toEqual([]);
    });

    it('sets loading=false even when fetch throws', async () => {
      mockFetch.mockRejectedValue(new Error('Network failure'));

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        // fetchSessionRefs propagates errors (try/finally, no catch)
        await result.current.fetchSessionRefs('session-123').catch(() => {});
      });

      expect(result.current.loading).toBe(false);
    });

    it('replaces refs on subsequent fetches', async () => {
      const ref2 = {
        ...sampleRef,
        entry: { ...sampleRef.entry, id: 'entry-002' },
      };

      mockFetch
        .mockResolvedValueOnce(makeResponse({ refs: [sampleRef] }) as unknown as Response)
        .mockResolvedValueOnce(makeResponse({ refs: [ref2] }) as unknown as Response);

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        await result.current.fetchSessionRefs('session-123');
      });

      expect(result.current.refs[0].entry.id).toBe('entry-001');

      await act(async () => {
        await result.current.fetchSessionRefs('session-456');
      });

      expect(result.current.refs[0].entry.id).toBe('entry-002');
    });
  });

  describe('submitFeedback', () => {
    it('submits feedback and updates confidence in refs', async () => {
      // First populate refs
      mockFetch
        .mockResolvedValueOnce(makeResponse({ refs: [sampleRef] }) as unknown as Response)
        .mockResolvedValueOnce(makeResponse({ confidence: 0.9 }) as unknown as Response);

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        await result.current.fetchSessionRefs('session-123');
      });

      let confidence: number | undefined;
      await act(async () => {
        confidence = await result.current.submitFeedback(
          'entry-001',
          'good',
          'relevant',
          'session-123'
        );
      });

      expect(confidence).toBe(0.9);
      expect(result.current.refs[0].entry.confidence).toBe(0.9);
    });

    it('calls the correct endpoint with correct payload', async () => {
      mockFetch.mockResolvedValue(makeResponse({ confidence: 0.75 }) as unknown as Response);

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        await result.current.submitFeedback('entry-abc', 'poor', 'injection', 'sess-xyz');
      });

      expect(mockFetch).toHaveBeenCalledWith('/api/internal/knowledge/entry-abc/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'sess-xyz',
          rating: 'poor',
          refType: 'injection',
        }),
      });
    });

    it('feedbackLoading is false after submit completes', async () => {
      mockFetch.mockResolvedValue(makeResponse({ confidence: 0.8 }) as unknown as Response);

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        await result.current.submitFeedback('entry-001', 'good', 'relevant', 'sess');
      });

      expect(result.current.feedbackLoading['entry-001']).toBe(false);
    });

    it('returns undefined when response is not ok', async () => {
      mockFetch.mockResolvedValue(makeResponse({}, false) as unknown as Response);

      const { result } = renderHook(() => useKnowledgeFeedback());

      let confidence: number | undefined;
      await act(async () => {
        confidence = await result.current.submitFeedback(
          'entry-001',
          'good',
          'relevant',
          'session-123'
        );
      });

      expect(confidence).toBeUndefined();
    });

    it('clears feedbackLoading even when fetch throws', async () => {
      mockFetch.mockRejectedValue(new Error('Submit failed'));

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        // submitFeedback propagates errors (try/finally, no catch)
        await result.current
          .submitFeedback('entry-001', 'good', 'relevant', 'session-123')
          .catch(() => {});
      });

      expect(result.current.feedbackLoading['entry-001']).toBe(false);
    });

    it('does not affect refs for other entries', async () => {
      const secondRef = {
        ...sampleRef,
        entry: { ...sampleRef.entry, id: 'entry-002', confidence: 0.5 },
      };

      mockFetch
        .mockResolvedValueOnce(
          makeResponse({ refs: [sampleRef, secondRef] }) as unknown as Response
        )
        .mockResolvedValueOnce(makeResponse({ confidence: 0.95 }) as unknown as Response);

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        await result.current.fetchSessionRefs('session-123');
      });

      await act(async () => {
        await result.current.submitFeedback('entry-001', 'good', 'relevant', 'session-123');
      });

      const entry002 = result.current.refs.find((r) => r.entry.id === 'entry-002');
      expect(entry002?.entry.confidence).toBe(0.5);
    });

    it('can handle multiple concurrent feedbackLoading states', async () => {
      mockFetch.mockResolvedValue(makeResponse({ confidence: 0.8 }) as unknown as Response);

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        await Promise.all([
          result.current.submitFeedback('entry-A', 'good', 'relevant', 'sess'),
          result.current.submitFeedback('entry-B', 'poor', 'relevant', 'sess'),
        ]);
      });

      expect(result.current.feedbackLoading['entry-A']).toBe(false);
      expect(result.current.feedbackLoading['entry-B']).toBe(false);
    });
  });

  describe('ref confidence update', () => {
    it('only updates the matching entry id in refs', async () => {
      const refs = [
        sampleRef,
        { ...sampleRef, entry: { ...sampleRef.entry, id: 'entry-002', confidence: 0.6 } },
        { ...sampleRef, entry: { ...sampleRef.entry, id: 'entry-003', confidence: 0.4 } },
      ];

      mockFetch
        .mockResolvedValueOnce(makeResponse({ refs }) as unknown as Response)
        .mockResolvedValueOnce(makeResponse({ confidence: 0.99 }) as unknown as Response);

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        await result.current.fetchSessionRefs('session-123');
      });

      await act(async () => {
        await result.current.submitFeedback('entry-002', 'good', 'relevant', 'session-123');
      });

      const entry001 = result.current.refs.find((r) => r.entry.id === 'entry-001');
      const entry002 = result.current.refs.find((r) => r.entry.id === 'entry-002');
      const entry003 = result.current.refs.find((r) => r.entry.id === 'entry-003');

      expect(entry001?.entry.confidence).toBe(0.8); // unchanged
      expect(entry002?.entry.confidence).toBe(0.99); // updated
      expect(entry003?.entry.confidence).toBe(0.4); // unchanged
    });
  });

  describe('empty refs', () => {
    it('fetchSessionRefs with empty response results in empty refs', async () => {
      mockFetch.mockResolvedValue(makeResponse({ refs: [] }) as unknown as Response);

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        await result.current.fetchSessionRefs('session-123');
      });

      expect(result.current.refs).toEqual([]);
    });

    it('submitFeedback with no existing refs does not crash', async () => {
      mockFetch.mockResolvedValue(makeResponse({ confidence: 0.8 }) as unknown as Response);

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        await result.current.submitFeedback('entry-001', 'good', 'relevant', 'session-123');
      });

      // refs stays empty, no crash
      expect(result.current.refs).toEqual([]);
    });
  });

  describe('waitFor pattern', () => {
    it('state updates are visible after act completes', async () => {
      mockFetch.mockResolvedValue(makeResponse({ refs: [sampleRef] }) as unknown as Response);

      const { result } = renderHook(() => useKnowledgeFeedback());

      await act(async () => {
        await result.current.fetchSessionRefs('session-123');
      });

      await waitFor(() => {
        expect(result.current.refs).toHaveLength(1);
      });
    });
  });
});
