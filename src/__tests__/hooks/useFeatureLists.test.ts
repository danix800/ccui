import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useFeatureLists } from '@/hooks/useFeatureLists';
import { api } from '@/utils/api';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('@/utils/api', () => ({
  api: {
    harness: {
      featureLists: vi.fn(),
    },
  },
}));

const mockFeatureLists = vi.mocked(api.harness.featureLists);

const makeResponse = (data: unknown, ok = true) => ({
  ok,
  status: ok ? 200 : 500,
  json: vi.fn().mockResolvedValue(data),
});

const sampleFeatureLists = [
  { id: 'fl-001', name: 'Feature List 1', status: 'active' },
  { id: 'fl-002', name: 'Feature List 2', status: 'completed' },
];

describe('useFeatureLists', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe('initial state', () => {
    it('has empty featureLists and total=0 initially', () => {
      mockFeatureLists.mockResolvedValue(
        makeResponse({ data: [], total: 0 }) as unknown as Response
      );

      const { result } = renderHook(() => useFeatureLists());

      expect(result.current.featureLists).toEqual([]);
      expect(result.current.total).toBe(0);
      expect(result.current.error).toBeNull();
    });

    it('starts in loading state', () => {
      mockFeatureLists.mockReturnValue(new Promise(() => {}));

      const { result } = renderHook(() => useFeatureLists());

      expect(result.current.loading).toBe(true);
    });
  });

  describe('successful fetch', () => {
    it('fetches and sets featureLists on mount', async () => {
      mockFeatureLists.mockResolvedValue(
        makeResponse({ data: sampleFeatureLists, total: 2 }) as unknown as Response
      );

      const { result } = renderHook(() => useFeatureLists());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.featureLists).toEqual(sampleFeatureLists);
      expect(result.current.total).toBe(2);
      expect(result.current.error).toBeNull();
    });

    it('calls api.harness.featureLists with no status when no options provided', async () => {
      mockFeatureLists.mockResolvedValue(
        makeResponse({ data: [], total: 0 }) as unknown as Response
      );

      renderHook(() => useFeatureLists());

      await waitFor(() => {
        expect(mockFeatureLists).toHaveBeenCalledWith({ status: undefined });
      });
    });

    it('passes status filter when provided', async () => {
      mockFeatureLists.mockResolvedValue(
        makeResponse({ data: [], total: 0 }) as unknown as Response
      );

      renderHook(() => useFeatureLists({ status: 'active' }));

      await waitFor(() => {
        expect(mockFeatureLists).toHaveBeenCalledWith({ status: 'active' });
      });
    });

    it('handles empty data response', async () => {
      mockFeatureLists.mockResolvedValue(
        makeResponse({ data: [], total: 0 }) as unknown as Response
      );

      const { result } = renderHook(() => useFeatureLists());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.featureLists).toEqual([]);
      expect(result.current.total).toBe(0);
    });
  });

  describe('error handling', () => {
    it('sets error when response is not ok', async () => {
      mockFeatureLists.mockResolvedValue(makeResponse({}, false) as unknown as Response);

      const { result } = renderHook(() => useFeatureLists());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.error).toBe('Failed to fetch (500)');
      expect(result.current.featureLists).toEqual([]);
    });

    it('sets error on network failure', async () => {
      mockFeatureLists.mockRejectedValue(new Error('Network error'));

      const { result } = renderHook(() => useFeatureLists());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.error).toBe('Network error');
    });

    it('sets "Unknown error" for non-Error thrown values', async () => {
      mockFeatureLists.mockRejectedValue('string error');

      const { result } = renderHook(() => useFeatureLists());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.error).toBe('Unknown error');
    });

    it('clears error on successful refetch', async () => {
      mockFeatureLists
        .mockRejectedValueOnce(new Error('First error'))
        .mockResolvedValue(
          makeResponse({ data: sampleFeatureLists, total: 2 }) as unknown as Response
        );

      const { result } = renderHook(() => useFeatureLists());

      await waitFor(() => {
        expect(result.current.error).toBe('First error');
      });

      await act(async () => {
        await result.current.refresh();
      });

      expect(result.current.error).toBeNull();
      expect(result.current.featureLists).toEqual(sampleFeatureLists);
    });
  });

  describe('refresh', () => {
    it('refresh() re-fetches data', async () => {
      mockFeatureLists
        .mockResolvedValueOnce(makeResponse({ data: [], total: 0 }) as unknown as Response)
        .mockResolvedValueOnce(
          makeResponse({ data: sampleFeatureLists, total: 2 }) as unknown as Response
        );

      const { result } = renderHook(() => useFeatureLists());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.featureLists).toEqual([]);

      await act(async () => {
        await result.current.refresh();
      });

      expect(result.current.featureLists).toEqual(sampleFeatureLists);
      expect(result.current.total).toBe(2);
    });
  });

  describe('auto-polling', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('polls at 10-second intervals', async () => {
      mockFeatureLists.mockResolvedValue(
        makeResponse({ data: [], total: 0 }) as unknown as Response
      );

      renderHook(() => useFeatureLists());

      // Flush initial fetch
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mockFeatureLists).toHaveBeenCalledTimes(1);

      await act(async () => {
        vi.advanceTimersByTime(10_000);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mockFeatureLists).toHaveBeenCalledTimes(2);

      await act(async () => {
        vi.advanceTimersByTime(10_000);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mockFeatureLists).toHaveBeenCalledTimes(3);
    });

    it('clears polling interval on unmount', async () => {
      mockFeatureLists.mockResolvedValue(
        makeResponse({ data: [], total: 0 }) as unknown as Response
      );

      const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
      const { unmount } = renderHook(() => useFeatureLists());

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      unmount();

      expect(clearIntervalSpy).toHaveBeenCalled();
      clearIntervalSpy.mockRestore();
    });
  });

  describe('with different status options', () => {
    it('re-fetches when status option changes', async () => {
      mockFeatureLists.mockResolvedValue(
        makeResponse({ data: [], total: 0 }) as unknown as Response
      );

      const { rerender } = renderHook(
        ({ status }: { status?: 'active' | 'completed' }) => useFeatureLists({ status }),
        { initialProps: { status: 'active' as 'active' | 'completed' } }
      );

      await waitFor(() => {
        expect(mockFeatureLists).toHaveBeenCalledWith({ status: 'active' });
      });

      rerender({ status: 'completed' as 'active' | 'completed' });

      await waitFor(() => {
        expect(mockFeatureLists).toHaveBeenCalledWith({ status: 'completed' });
      });
    });
  });
});
