import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useMemory } from '@/hooks/useMemory';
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

const sampleFiles = [
  { name: 'MEMORY.md', content: '# Memory\nSome content' },
  { name: 'feedback.md', content: '# Feedback' },
];

describe('useMemory', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe('initial state', () => {
    it('returns empty files and null selectedFile initially', () => {
      const { result } = renderHook(() => useMemory(undefined));

      expect(result.current.files).toEqual([]);
      expect(result.current.selectedFile).toBeNull();
      expect(result.current.isLoading).toBe(false);
    });

    it('does not fetch when projectName is undefined', () => {
      renderHook(() => useMemory(undefined));

      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('successful fetch', () => {
    it('fetches memory files for given projectName', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, files: sampleFiles }) as unknown as Response
      );

      renderHook(() => useMemory('my-project'));

      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledWith('/api/projects/my-project/memory');
      });
    });

    it('sets files and selects first file', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, files: sampleFiles }) as unknown as Response
      );

      const { result } = renderHook(() => useMemory('my-project'));

      await waitFor(() => {
        expect(result.current.files).toEqual(sampleFiles);
      });

      expect(result.current.selectedFile).toEqual(sampleFiles[0]);
    });

    it('handles empty files array', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, files: [] }) as unknown as Response
      );

      const { result } = renderHook(() => useMemory('my-project'));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.files).toEqual([]);
      expect(result.current.selectedFile).toBeNull();
    });

    it('does not update files when success is false', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: false, files: sampleFiles }) as unknown as Response
      );

      const { result } = renderHook(() => useMemory('my-project'));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.files).toEqual([]);
    });
  });

  describe('selectedFile persistence', () => {
    it('keeps current selection when refresh includes same file', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, files: sampleFiles }) as unknown as Response
      );

      const { result } = renderHook(() => useMemory('my-project'));

      await waitFor(() => {
        expect(result.current.files).toHaveLength(2);
      });

      // Select the second file
      act(() => {
        result.current.selectFile('feedback.md');
      });

      expect(result.current.selectedFile?.name).toBe('feedback.md');

      // Refresh — same files come back
      await act(async () => {
        await result.current.refresh();
      });

      // Should keep feedback.md selected (content may be updated)
      expect(result.current.selectedFile?.name).toBe('feedback.md');
    });

    it('falls back to first file if selected file is removed', async () => {
      const initialFiles = [
        { name: 'MEMORY.md', content: 'v1' },
        { name: 'temp.md', content: 'temp' },
      ];
      const updatedFiles = [{ name: 'MEMORY.md', content: 'v2' }];

      mockFetch
        .mockResolvedValueOnce(
          makeResponse({ success: true, files: initialFiles }) as unknown as Response
        )
        .mockResolvedValueOnce(
          makeResponse({ success: true, files: updatedFiles }) as unknown as Response
        );

      const { result } = renderHook(() => useMemory('my-project'));

      await waitFor(() => {
        expect(result.current.files).toHaveLength(2);
      });

      act(() => {
        result.current.selectFile('temp.md');
      });

      await act(async () => {
        await result.current.refresh();
      });

      // temp.md was removed; should select MEMORY.md
      expect(result.current.selectedFile?.name).toBe('MEMORY.md');
    });
  });

  describe('selectFile', () => {
    it('selects a file by name', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, files: sampleFiles }) as unknown as Response
      );

      const { result } = renderHook(() => useMemory('my-project'));

      await waitFor(() => {
        expect(result.current.files).toHaveLength(2);
      });

      act(() => {
        result.current.selectFile('feedback.md');
      });

      expect(result.current.selectedFile).toEqual(sampleFiles[1]);
    });

    it('does nothing when file name not found', async () => {
      mockFetch.mockResolvedValue(
        makeResponse({ success: true, files: sampleFiles }) as unknown as Response
      );

      const { result } = renderHook(() => useMemory('my-project'));

      await waitFor(() => {
        expect(result.current.files).toHaveLength(2);
      });

      const before = result.current.selectedFile;
      act(() => {
        result.current.selectFile('nonexistent.md');
      });

      expect(result.current.selectedFile).toEqual(before);
    });
  });

  describe('error handling', () => {
    it('handles network errors gracefully', async () => {
      mockFetch.mockRejectedValue(new Error('Network error'));

      const { result } = renderHook(() => useMemory('my-project'));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.files).toEqual([]);
    });
  });

  describe('loading state', () => {
    it('sets isLoading true during fetch', async () => {
      let resolveFetch: (value: unknown) => void;
      const pendingPromise = new Promise((resolve) => {
        resolveFetch = resolve;
      });

      mockFetch.mockReturnValue(pendingPromise as Promise<Response>);

      const { result } = renderHook(() => useMemory('my-project'));

      expect(result.current.isLoading).toBe(true);

      await act(async () => {
        resolveFetch({ ok: true, json: async () => ({ success: true, files: [] }) });
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
    });
  });

  describe('refresh', () => {
    it('refresh() re-fetches data', async () => {
      mockFetch
        .mockResolvedValueOnce(
          makeResponse({ success: true, files: sampleFiles }) as unknown as Response
        )
        .mockResolvedValueOnce(
          makeResponse({ success: true, files: [sampleFiles[0]] }) as unknown as Response
        );

      const { result } = renderHook(() => useMemory('my-project'));

      await waitFor(() => {
        expect(result.current.files).toHaveLength(2);
      });

      await act(async () => {
        await result.current.refresh();
      });

      expect(result.current.files).toHaveLength(1);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });
});
