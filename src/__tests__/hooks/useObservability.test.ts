import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useObservability } from '@/hooks/useObservability';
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

const sampleData = {
  injection: {
    totalEvents: 100,
    ftsHitRate: 0.8,
    fallbackRate: 0.1,
    emptyRate: 0.05,
    avgInjectedCount: 3.2,
    filterRate: 0.15,
  },
  feedback: {
    relevance: { positive: 50, negative: 10 },
    quality: { positive: 45, negative: 15 },
    bySource: { human: 30, agent: 70 },
  },
  extraction: {
    totalExtracted: 200,
    sessionsProcessed: 50,
    pendingSessions: 5,
    survivalRate: 0.75,
    citationRate: 0.4,
    avgCurrentConfidence: 0.7,
    dedupSkipRate: 0.2,
  },
  sourceBreakdown: { human: 30, agent: 70 },
};

describe('useObservability', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe('initial state', () => {
    it('has null data, isLoading=false, null error when disabled', () => {
      const { result } = renderHook(() => useObservability(7, false));

      expect(result.current.data).toBeNull();
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBeNull();
    });

    it('starts with nextRefreshIn = 60', () => {
      const { result } = renderHook(() => useObservability(7, false));
      expect(result.current.nextRefreshIn).toBe(60);
    });

    it('does not fetch when disabled', () => {
      renderHook(() => useObservability(7, false));
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('when enabled', () => {
    it('fetches data on mount', async () => {
      mockFetch.mockResolvedValue(makeResponse(sampleData) as unknown as Response);

      const { result } = renderHook(() => useObservability(7, true));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(mockFetch).toHaveBeenCalledWith('/api/internal/knowledge/observability?days=7');
      expect(result.current.data).toEqual(sampleData);
      expect(result.current.error).toBeNull();
    });

    it('passes days parameter to API', async () => {
      mockFetch.mockResolvedValue(makeResponse(sampleData) as unknown as Response);

      renderHook(() => useObservability(30, true));

      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledWith('/api/internal/knowledge/observability?days=30');
      });
    });

    it('sets isLoading to false after fetch completes', async () => {
      mockFetch.mockResolvedValue(makeResponse(sampleData) as unknown as Response);

      const { result } = renderHook(() => useObservability(7, true));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
    });
  });

  describe('error handling', () => {
    it('sets error when response is not ok', async () => {
      mockFetch.mockResolvedValue(makeResponse({}, false, 500) as unknown as Response);

      const { result } = renderHook(() => useObservability(7, true));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.error).toBe('HTTP 500');
      expect(result.current.data).toBeNull();
    });

    it('sets error on network failure', async () => {
      mockFetch.mockRejectedValue(new Error('Network error'));

      const { result } = renderHook(() => useObservability(7, true));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.error).toBe('Network error');
    });

    it('sets "Unknown error" for non-Error thrown values', async () => {
      mockFetch.mockRejectedValue('string error');

      const { result } = renderHook(() => useObservability(7, true));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.error).toBe('Unknown error');
    });

    it('clears error on successful refresh after error', async () => {
      mockFetch
        .mockRejectedValueOnce(new Error('First error'))
        .mockResolvedValueOnce(makeResponse(sampleData) as unknown as Response);

      const { result } = renderHook(() => useObservability(7, true));

      await waitFor(() => {
        expect(result.current.error).toBe('First error');
      });

      await act(async () => {
        await result.current.refresh();
      });

      expect(result.current.error).toBeNull();
      expect(result.current.data).toEqual(sampleData);
    });
  });

  describe('refresh', () => {
    it('refresh() re-fetches data', async () => {
      const updatedData = {
        ...sampleData,
        injection: { ...sampleData.injection, totalEvents: 200 },
      };

      mockFetch
        .mockResolvedValueOnce(makeResponse(sampleData) as unknown as Response)
        .mockResolvedValueOnce(makeResponse(updatedData) as unknown as Response);

      const { result } = renderHook(() => useObservability(7, true));

      await waitFor(() => {
        expect(result.current.data?.injection.totalEvents).toBe(100);
      });

      await act(async () => {
        await result.current.refresh();
      });

      expect(result.current.data?.injection.totalEvents).toBe(200);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('resets nextRefreshIn to 60 after refresh', async () => {
      mockFetch.mockResolvedValue(makeResponse(sampleData) as unknown as Response);

      const { result } = renderHook(() => useObservability(7, true));

      await waitFor(() => {
        expect(result.current.data).not.toBeNull();
      });

      await act(async () => {
        await result.current.refresh();
      });

      expect(result.current.nextRefreshIn).toBe(60);
    });
  });

  describe('auto-refresh with fake timers', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('auto-refreshes every 60 seconds when enabled', async () => {
      mockFetch.mockResolvedValue(makeResponse(sampleData) as unknown as Response);

      renderHook(() => useObservability(7, true));

      // Flush initial fetch
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Advance 60 seconds
      await act(async () => {
        vi.advanceTimersByTime(60_000);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('stops auto-refresh when disabled', async () => {
      mockFetch.mockResolvedValue(makeResponse(sampleData) as unknown as Response);

      const { rerender } = renderHook(({ enabled }) => useObservability(7, enabled), {
        initialProps: { enabled: true },
      });

      // Flush initial fetch
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);

      rerender({ enabled: false });

      // Advance 120 seconds
      await act(async () => {
        vi.advanceTimersByTime(120_000);
        await Promise.resolve();
      });

      // Still only 1 call — no additional polling after disable
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('clears timer on unmount', async () => {
      mockFetch.mockResolvedValue(makeResponse(sampleData) as unknown as Response);

      const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
      const { unmount } = renderHook(() => useObservability(7, true));

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      unmount();

      expect(clearIntervalSpy).toHaveBeenCalled();
      clearIntervalSpy.mockRestore();
    });

    it('decrements nextRefreshIn every second after successful fetch', async () => {
      mockFetch.mockResolvedValue(makeResponse(sampleData) as unknown as Response);

      const { result } = renderHook(() => useObservability(7, true));

      // Flush initial fetch
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(result.current.nextRefreshIn).toBe(60);

      // Advance 10 seconds to trigger countdown ticks
      await act(async () => {
        vi.advanceTimersByTime(10_000);
        await Promise.resolve();
      });

      // nextRefreshIn should have decreased
      expect(result.current.nextRefreshIn).toBeLessThanOrEqual(50);
    });

    it('nextRefreshIn does not go below 0', async () => {
      mockFetch.mockResolvedValue(makeResponse(sampleData) as unknown as Response);

      const { result } = renderHook(() => useObservability(7, true));

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      // Advance way past the refresh interval
      await act(async () => {
        vi.advanceTimersByTime(120_000);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(result.current.nextRefreshIn).toBeGreaterThanOrEqual(0);
    });
  });

  describe('days changes', () => {
    it('re-fetches when days parameter changes', async () => {
      mockFetch.mockResolvedValue(makeResponse(sampleData) as unknown as Response);

      const { rerender } = renderHook(({ days }) => useObservability(days, true), {
        initialProps: { days: 7 },
      });

      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledWith('/api/internal/knowledge/observability?days=7');
      });

      rerender({ days: 30 });

      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledWith('/api/internal/knowledge/observability?days=30');
      });
    });
  });
});
