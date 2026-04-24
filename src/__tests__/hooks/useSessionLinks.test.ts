import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useSessionLinks } from '@/hooks/useSessionLinks';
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

const makeResponse = (data: unknown, ok = true, status = 200) => ({
  ok,
  status,
  json: vi.fn().mockResolvedValue(data),
});

const sampleLinks = [
  {
    linkedSessionId: 'session-linked-1',
    linkType: 'bidirectional',
    direction: 'outbound',
    createdAt: '2024-01-01',
    summary: 'Link summary',
  },
  {
    linkedSessionId: 'session-linked-2',
    linkType: 'bidirectional',
    direction: 'inbound',
    createdAt: '2024-01-02',
    summary: null,
  },
];

describe('useSessionLinks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe('initial state', () => {
    it('has empty links and loading=false when sessionId is null', async () => {
      const { result } = renderHook(() => useSessionLinks(null));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.links).toEqual([]);
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('fetchLinks', () => {
    it('fetches links for a valid sessionId', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, links: sampleLinks }) as unknown as Response
      );

      const { result } = renderHook(() => useSessionLinks('session-abc'));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(mockFetch).toHaveBeenCalledWith('/api/internal/knowledge/session-links/session-abc');
      expect(result.current.links).toEqual(sampleLinks);
    });

    it('sets empty links on non-ok response', async () => {
      mockFetch.mockResolvedValue(makeResponse({}, false, 404) as unknown as Response);

      const { result } = renderHook(() => useSessionLinks('session-abc'));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.links).toEqual([]);
    });

    it('sets empty links on network error', async () => {
      mockFetch.mockRejectedValue(new Error('Network error'));

      const { result } = renderHook(() => useSessionLinks('session-abc'));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.links).toEqual([]);
    });

    it('uses nullish coalescing for missing links in response', async () => {
      mockFetch.mockResolvedValue(makeResponse({ success: true }) as unknown as Response);

      const { result } = renderHook(() => useSessionLinks('session-abc'));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.links).toEqual([]);
    });
  });

  describe('refresh', () => {
    it('refresh() re-fetches session links', async () => {
      mockFetch
        .mockResolvedValueOnce(makeResponse({ success: true, links: [] }) as unknown as Response)
        .mockResolvedValueOnce(
          makeResponse({ success: true, links: sampleLinks }) as unknown as Response
        );

      const { result } = renderHook(() => useSessionLinks('session-abc'));

      await waitFor(() => {
        expect(result.current.links).toEqual([]);
      });

      await act(async () => {
        await result.current.refresh();
      });

      expect(result.current.links).toEqual(sampleLinks);
    });
  });

  describe('createLink', () => {
    it('posts to the session-links endpoint and refreshes', async () => {
      mockFetch
        .mockResolvedValueOnce(makeResponse({ success: true, links: [] }) as unknown as Response) // initial fetch
        .mockResolvedValueOnce(makeResponse({ success: true }) as unknown as Response) // POST
        .mockResolvedValueOnce(
          makeResponse({ success: true, links: sampleLinks }) as unknown as Response
        ); // refresh

      const { result } = renderHook(() => useSessionLinks('session-abc'));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      await act(async () => {
        await result.current.createLink('session-linked-1');
      });

      expect(mockFetch).toHaveBeenCalledWith('/api/internal/knowledge/session-links', {
        method: 'POST',
        body: JSON.stringify({
          sourceSessionId: 'session-abc',
          targetSessionId: 'session-linked-1',
          bidirectional: true,
        }),
      });
      expect(result.current.links).toEqual(sampleLinks);
    });

    it('does nothing if sessionId is null', async () => {
      const { result } = renderHook(() => useSessionLinks(null));

      await act(async () => {
        await result.current.createLink('session-linked-1');
      });

      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('does not refresh when POST fails', async () => {
      mockFetch
        .mockResolvedValueOnce(makeResponse({ success: true, links: [] }) as unknown as Response)
        .mockResolvedValueOnce(makeResponse({}, false, 500) as unknown as Response);

      const { result } = renderHook(() => useSessionLinks('session-abc'));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      await act(async () => {
        await result.current.createLink('session-linked-1');
      });

      // Only 2 calls: initial fetch + failed POST (no refresh)
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('handles thrown error in createLink', async () => {
      mockFetch
        .mockResolvedValueOnce(makeResponse({ success: true, links: [] }) as unknown as Response)
        .mockRejectedValueOnce(new Error('POST failed'));

      const { result } = renderHook(() => useSessionLinks('session-abc'));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Should not throw
      await act(async () => {
        await result.current.createLink('session-linked-1');
      });
    });
  });

  describe('removeLink', () => {
    it('deletes the session link and refreshes', async () => {
      mockFetch
        .mockResolvedValueOnce(
          makeResponse({ success: true, links: sampleLinks }) as unknown as Response
        )
        .mockResolvedValueOnce(makeResponse({ success: true }) as unknown as Response) // DELETE
        .mockResolvedValueOnce(
          makeResponse({ success: true, links: [sampleLinks[0]] }) as unknown as Response
        );

      const { result } = renderHook(() => useSessionLinks('session-abc'));

      await waitFor(() => {
        expect(result.current.links).toHaveLength(2);
      });

      await act(async () => {
        await result.current.removeLink('session-linked-2');
      });

      expect(mockFetch).toHaveBeenCalledWith(
        '/api/internal/knowledge/session-links/session-abc/session-linked-2',
        { method: 'DELETE' }
      );
      expect(result.current.links).toHaveLength(1);
    });

    it('does nothing if sessionId is null', async () => {
      const { result } = renderHook(() => useSessionLinks(null));

      await act(async () => {
        await result.current.removeLink('session-linked-1');
      });

      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('does not refresh when DELETE fails', async () => {
      mockFetch
        .mockResolvedValueOnce(
          makeResponse({ success: true, links: sampleLinks }) as unknown as Response
        )
        .mockResolvedValueOnce(makeResponse({}, false, 500) as unknown as Response);

      const { result } = renderHook(() => useSessionLinks('session-abc'));

      await waitFor(() => {
        expect(result.current.links).toHaveLength(2);
      });

      await act(async () => {
        await result.current.removeLink('session-linked-1');
      });

      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('handles thrown error in removeLink', async () => {
      mockFetch
        .mockResolvedValueOnce(makeResponse({ success: true, links: [] }) as unknown as Response)
        .mockRejectedValueOnce(new Error('DELETE failed'));

      const { result } = renderHook(() => useSessionLinks('session-abc'));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Should not throw
      await act(async () => {
        await result.current.removeLink('session-linked-1');
      });
    });
  });

  describe('sessionId changes', () => {
    it('re-fetches when sessionId changes', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, links: [] }) as unknown as Response
      );

      const { rerender } = renderHook(({ sessionId }) => useSessionLinks(sessionId), {
        initialProps: { sessionId: 'session-001' as string | null },
      });

      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledWith('/api/internal/knowledge/session-links/session-001');
      });

      rerender({ sessionId: 'session-002' });

      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledWith('/api/internal/knowledge/session-links/session-002');
      });
    });

    it('clears links when sessionId changes to null', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, links: sampleLinks }) as unknown as Response
      );

      const { result, rerender } = renderHook(({ sessionId }) => useSessionLinks(sessionId), {
        initialProps: { sessionId: 'session-001' as string | null },
      });

      await waitFor(() => {
        expect(result.current.links).toHaveLength(2);
      });

      rerender({ sessionId: null });

      await waitFor(() => {
        expect(result.current.links).toEqual([]);
      });
    });
  });
});
