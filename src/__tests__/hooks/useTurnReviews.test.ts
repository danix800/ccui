import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useTurnReviews } from '@/hooks/useTurnReviews';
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

const sampleReview = {
  id: 1,
  sessionId: 'session-abc',
  turnIndex: 0,
  rating: 'good' as const,
  reason: 'Great response',
  createdAt: '2024-01-01',
  updatedAt: '2024-01-01',
};

const sampleReview2 = {
  id: 2,
  sessionId: 'session-abc',
  turnIndex: 1,
  rating: 'poor' as const,
  reason: null,
  createdAt: '2024-01-02',
  updatedAt: '2024-01-02',
};

describe('useTurnReviews', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe('initial state', () => {
    it('has empty reviews, loading=false, empty submitting', () => {
      const { result } = renderHook(() => useTurnReviews());

      expect(result.current.reviews).toEqual({});
      expect(result.current.loading).toBe(false);
      expect(result.current.submitting).toEqual({});
    });
  });

  describe('fetchReviews', () => {
    it('fetches reviews and maps them by turnIndex', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({
          success: true,
          reviews: [sampleReview, sampleReview2],
        }) as unknown as Response
      );

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.fetchReviews('session-abc');
      });

      expect(mockFetch).toHaveBeenCalledWith('/api/turn-reviews/session-abc');
      expect(result.current.reviews[0]).toEqual(sampleReview);
      expect(result.current.reviews[1]).toEqual(sampleReview2);
    });

    it('URL-encodes the sessionId', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, reviews: [] }) as unknown as Response
      );

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.fetchReviews('session/with/slashes');
      });

      expect(mockFetch).toHaveBeenCalledWith('/api/turn-reviews/session%2Fwith%2Fslashes');
    });

    it('loading is false after fetch completes', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, reviews: [] }) as unknown as Response
      );

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.fetchReviews('session-abc');
      });

      expect(result.current.loading).toBe(false);
    });

    it('does not update reviews when response is not ok', async () => {
      mockFetch.mockResolvedValue(makeResponse({}, false) as unknown as Response);

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.fetchReviews('session-abc');
      });

      expect(result.current.reviews).toEqual({});
    });

    it('does not update reviews when success is false', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: false, reviews: [sampleReview] }) as unknown as Response
      );

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.fetchReviews('session-abc');
      });

      expect(result.current.reviews).toEqual({});
    });

    it('handles network error gracefully', async () => {
      mockFetch.mockRejectedValue(new Error('Network failure'));

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.fetchReviews('session-abc');
      });

      expect(result.current.reviews).toEqual({});
      expect(result.current.loading).toBe(false);
    });

    it('handles empty reviews array', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, reviews: [] }) as unknown as Response
      );

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.fetchReviews('session-abc');
      });

      expect(result.current.reviews).toEqual({});
    });

    it('replaces all reviews on re-fetch', async () => {
      mockFetch
        .mockResolvedValueOnce(
          makeResponse({
            success: true,
            reviews: [sampleReview, sampleReview2],
          }) as unknown as Response
        )
        .mockResolvedValueOnce(
          makeResponse({ success: true, reviews: [sampleReview] }) as unknown as Response
        );

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.fetchReviews('session-abc');
      });

      expect(Object.keys(result.current.reviews)).toHaveLength(2);

      await act(async () => {
        await result.current.fetchReviews('session-abc');
      });

      expect(Object.keys(result.current.reviews)).toHaveLength(1);
    });
  });

  describe('submitReview', () => {
    it('posts review and updates reviews map', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, review: sampleReview }) as unknown as Response
      );

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.submitReview('session-abc', 0, 'good', 'Great response');
      });

      expect(mockFetch).toHaveBeenCalledWith('/api/turn-reviews/session-abc/0', {
        method: 'POST',
        body: JSON.stringify({ rating: 'good', reason: 'Great response' }),
      });
      expect(result.current.reviews[0]).toEqual(sampleReview);
    });

    it('URL-encodes sessionId in submitReview', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, review: sampleReview }) as unknown as Response
      );

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.submitReview('session/abc', 0, 'good');
      });

      expect(mockFetch).toHaveBeenCalledWith(
        '/api/turn-reviews/session%2Fabc/0',
        expect.any(Object)
      );
    });

    it('submits without reason', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, review: sampleReview }) as unknown as Response
      );

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.submitReview('session-abc', 0, 'good');
      });

      expect(mockFetch).toHaveBeenCalledWith(expect.any(String), {
        method: 'POST',
        body: JSON.stringify({ rating: 'good', reason: undefined }),
      });
    });

    it('submitting is false after submit completes', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, review: sampleReview }) as unknown as Response
      );

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.submitReview('session-abc', 0, 'good');
      });

      expect(result.current.submitting[0]).toBe(false);
    });

    it('does not update reviews when response is not ok', async () => {
      mockFetch.mockResolvedValue(makeResponse({}, false) as unknown as Response);

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.submitReview('session-abc', 0, 'good');
      });

      expect(result.current.reviews).toEqual({});
      expect(result.current.submitting[0]).toBe(false);
    });

    it('does not update reviews when success is false', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: false, review: sampleReview }) as unknown as Response
      );

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.submitReview('session-abc', 0, 'good');
      });

      expect(result.current.reviews).toEqual({});
    });

    it('handles thrown error in submitReview', async () => {
      mockFetch.mockRejectedValue(new Error('Submit failed'));

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.submitReview('session-abc', 0, 'good');
      });

      expect(result.current.reviews).toEqual({});
      expect(result.current.submitting[0]).toBe(false);
    });

    it('updates multiple different turnIndex entries independently', async () => {
      mockFetch
        .mockResolvedValueOnce(
          makeResponse({ success: true, review: sampleReview }) as unknown as Response
        )
        .mockResolvedValueOnce(
          makeResponse({ success: true, review: sampleReview2 }) as unknown as Response
        );

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.submitReview('session-abc', 0, 'good', 'Great');
      });

      await act(async () => {
        await result.current.submitReview('session-abc', 1, 'poor');
      });

      expect(result.current.reviews[0]).toEqual(sampleReview);
      expect(result.current.reviews[1]).toEqual(sampleReview2);
    });
  });

  describe('deleteReview', () => {
    it('deletes a review and removes it from map', async () => {
      mockFetch
        .mockResolvedValueOnce(
          makeResponse({
            success: true,
            reviews: [sampleReview, sampleReview2],
          }) as unknown as Response
        )
        .mockResolvedValueOnce(makeResponse({ success: true }) as unknown as Response);

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.fetchReviews('session-abc');
      });

      expect(result.current.reviews[0]).toEqual(sampleReview);
      expect(result.current.reviews[1]).toEqual(sampleReview2);

      await act(async () => {
        await result.current.deleteReview('session-abc', 0);
      });

      expect(mockFetch).toHaveBeenCalledWith('/api/turn-reviews/session-abc/0', {
        method: 'DELETE',
      });
      expect(result.current.reviews[0]).toBeUndefined();
      expect(result.current.reviews[1]).toEqual(sampleReview2);
    });

    it('submitting is false after delete completes', async () => {
      mockFetch.mockResolvedValue(makeResponse({ success: true }) as unknown as Response);

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.deleteReview('session-abc', 2);
      });

      expect(result.current.submitting[2]).toBe(false);
    });

    it('does not remove review when response is not ok', async () => {
      mockFetch
        .mockResolvedValueOnce(
          makeResponse({ success: true, reviews: [sampleReview] }) as unknown as Response
        )
        .mockResolvedValueOnce(makeResponse({}, false) as unknown as Response);

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.fetchReviews('session-abc');
      });

      await act(async () => {
        await result.current.deleteReview('session-abc', 0);
      });

      expect(result.current.reviews[0]).toEqual(sampleReview);
    });

    it('handles thrown error in deleteReview', async () => {
      mockFetch.mockRejectedValue(new Error('Delete failed'));

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.deleteReview('session-abc', 0);
      });

      expect(result.current.reviews).toEqual({});
      expect(result.current.submitting[0]).toBe(false);
    });

    it('URL-encodes sessionId in deleteReview', async () => {
      mockFetch.mockResolvedValue(makeResponse({ success: true }) as unknown as Response);

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.deleteReview('session/abc', 1);
      });

      expect(mockFetch).toHaveBeenCalledWith('/api/turn-reviews/session%2Fabc/1', {
        method: 'DELETE',
      });
    });
  });

  describe('combined operations', () => {
    it('can fetch and then submit for same session', async () => {
      mockFetch
        .mockResolvedValueOnce(
          makeResponse({ success: true, reviews: [sampleReview] }) as unknown as Response
        )
        .mockResolvedValueOnce(
          makeResponse({ success: true, review: sampleReview2 }) as unknown as Response
        );

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.fetchReviews('session-abc');
      });

      expect(result.current.reviews[0]).toEqual(sampleReview);

      await act(async () => {
        await result.current.submitReview('session-abc', 1, 'poor');
      });

      expect(result.current.reviews[0]).toEqual(sampleReview);
      expect(result.current.reviews[1]).toEqual(sampleReview2);
    });

    it('waitFor verifies state after async operations', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, reviews: [sampleReview] }) as unknown as Response
      );

      const { result } = renderHook(() => useTurnReviews());

      await act(async () => {
        await result.current.fetchReviews('session-abc');
      });

      await waitFor(() => {
        expect(result.current.reviews[0]).toEqual(sampleReview);
        expect(result.current.loading).toBe(false);
      });
    });
  });
});
