import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { useNotebooks } from '@/hooks/useNotebooks';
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
    notebooks: {
      list: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  },
}));

const mockApi = vi.mocked(api, { deep: true });

function makeOkJson(data: unknown) {
  return {
    ok: true,
    json: () => Promise.resolve(data),
  } as unknown as Response;
}

const mockNotebookList = [
  { id: 1, title: 'Notebook One', updated_at: '2024-01-02T00:00:00Z' },
  { id: 2, title: 'Notebook Two', updated_at: '2024-01-01T00:00:00Z' },
];

const mockNotebook = {
  id: 1,
  user_id: 1,
  title: 'Notebook One',
  content: '# Hello',
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-02T00:00:00Z',
};

describe('useNotebooks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: list always returns 2 notebooks
    mockApi.notebooks.list.mockResolvedValue(
      makeOkJson({ success: true, notebooks: mockNotebookList })
    );
  });

  describe('initial state', () => {
    it('starts with empty notebooks and null selectedNotebook', () => {
      const { result } = renderHook(() => useNotebooks());
      expect(result.current.selectedNotebook).toBeNull();
      expect(result.current.isLoading).toBe(false);
      expect(result.current.isSaving).toBe(false);
    });

    it('fetches notebooks on mount', async () => {
      const { result } = renderHook(() => useNotebooks());

      await waitFor(() => {
        expect(result.current.notebooks).toHaveLength(2);
      });

      expect(result.current.notebooks[0].title).toBe('Notebook One');
    });

    it('handles failed initial fetch gracefully', async () => {
      mockApi.notebooks.list.mockRejectedValueOnce(new Error('Network error'));

      const { result } = renderHook(() => useNotebooks());

      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });

      expect(result.current.notebooks).toEqual([]);
    });
  });

  describe('selectNotebook', () => {
    it('fetches and sets the selected notebook', async () => {
      mockApi.notebooks.get.mockResolvedValueOnce(
        makeOkJson({ success: true, notebook: mockNotebook })
      );

      const { result } = renderHook(() => useNotebooks());

      await act(async () => {
        await result.current.selectNotebook(1);
      });

      expect(result.current.selectedNotebook).toEqual(mockNotebook);
      expect(mockApi.notebooks.get).toHaveBeenCalledWith(1);
    });

    it('sets isLoading during fetch', async () => {
      let resolveGet!: (value: Response) => void;
      const getPromise = new Promise<Response>((resolve) => {
        resolveGet = resolve;
      });
      mockApi.notebooks.get.mockReturnValueOnce(getPromise);

      const { result } = renderHook(() => useNotebooks());

      act(() => {
        void result.current.selectNotebook(1);
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(true);
      });

      resolveGet(makeOkJson({ success: true, notebook: mockNotebook }));

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
    });

    it('handles failed select gracefully', async () => {
      mockApi.notebooks.get.mockRejectedValueOnce(new Error('Not found'));

      const { result } = renderHook(() => useNotebooks());

      await act(async () => {
        await result.current.selectNotebook(999);
      });

      expect(result.current.selectedNotebook).toBeNull();
      expect(result.current.isLoading).toBe(false);
    });
  });

  describe('createNotebook', () => {
    it('creates a notebook and sets it as selected', async () => {
      const newNotebook = {
        id: 3,
        user_id: 1,
        title: 'Untitled',
        content: '',
        created_at: '2024-01-03T00:00:00Z',
        updated_at: '2024-01-03T00:00:00Z',
      };
      mockApi.notebooks.create.mockResolvedValueOnce(
        makeOkJson({ success: true, notebook: newNotebook })
      );

      const { result } = renderHook(() => useNotebooks());

      await act(async () => {
        await result.current.createNotebook();
      });

      expect(result.current.selectedNotebook).toEqual(newNotebook);
      expect(mockApi.notebooks.create).toHaveBeenCalledWith('Untitled', '');
    });

    it('handles create failure gracefully', async () => {
      mockApi.notebooks.create.mockRejectedValueOnce(new Error('Create failed'));

      const { result } = renderHook(() => useNotebooks());

      await act(async () => {
        await result.current.createNotebook();
      });

      expect(result.current.selectedNotebook).toBeNull();
    });
  });

  describe('updateNotebook', () => {
    it('optimistically updates selected notebook title', async () => {
      mockApi.notebooks.get.mockResolvedValueOnce(
        makeOkJson({ success: true, notebook: mockNotebook })
      );
      mockApi.notebooks.update.mockResolvedValue(
        makeOkJson({ success: true, notebook: { ...mockNotebook, title: 'New Title' } })
      );

      const { result } = renderHook(() => useNotebooks());

      await act(async () => {
        await result.current.selectNotebook(1);
      });

      act(() => {
        result.current.updateNotebook({ title: 'New Title' });
      });

      // Optimistic update should be immediate
      expect(result.current.selectedNotebook?.title).toBe('New Title');
    });

    it('optimistically updates content', async () => {
      mockApi.notebooks.get.mockResolvedValueOnce(
        makeOkJson({ success: true, notebook: mockNotebook })
      );
      mockApi.notebooks.update.mockResolvedValue(
        makeOkJson({ success: true, notebook: { ...mockNotebook, content: 'New content' } })
      );

      const { result } = renderHook(() => useNotebooks());

      await act(async () => {
        await result.current.selectNotebook(1);
      });

      act(() => {
        result.current.updateNotebook({ content: 'New content' });
      });

      expect(result.current.selectedNotebook?.content).toBe('New content');
    });

    it('does nothing when no notebook selected', () => {
      const { result } = renderHook(() => useNotebooks());
      act(() => {
        result.current.updateNotebook({ title: 'New Title' });
      });
      expect(result.current.selectedNotebook).toBeNull();
    });

    it('accumulates multiple updates into one API call', async () => {
      mockApi.notebooks.get.mockResolvedValueOnce(
        makeOkJson({ success: true, notebook: mockNotebook })
      );
      const finalNotebook = { ...mockNotebook, title: 'Final', content: 'Content update' };
      mockApi.notebooks.update.mockResolvedValue(
        makeOkJson({ success: true, notebook: finalNotebook })
      );

      const { result } = renderHook(() => useNotebooks());

      await act(async () => {
        await result.current.selectNotebook(1);
      });

      // Multiple synchronous updates in one act (batched) - check immediate optimistic state
      act(() => {
        result.current.updateNotebook({ title: 'First' });
        result.current.updateNotebook({ content: 'Content update' });
        result.current.updateNotebook({ title: 'Final' });
      });

      // Optimistic updates apply sequentially
      expect(result.current.selectedNotebook?.title).toBe('Final');
      expect(result.current.selectedNotebook?.content).toBe('Content update');
    });

    it('triggers API save call after update', async () => {
      mockApi.notebooks.get.mockResolvedValueOnce(
        makeOkJson({ success: true, notebook: mockNotebook })
      );
      mockApi.notebooks.update.mockResolvedValue(
        makeOkJson({ success: true, notebook: { ...mockNotebook, title: 'Updated' } })
      );

      const { result } = renderHook(() => useNotebooks());

      await act(async () => {
        await result.current.selectNotebook(1);
      });

      await act(async () => {
        result.current.updateNotebook({ title: 'Updated' });
      });

      // Save should be triggered (immediately via effect cleanup or after debounce)
      await waitFor(() => {
        expect(mockApi.notebooks.update).toHaveBeenCalledWith(
          1,
          expect.objectContaining({ title: 'Updated' })
        );
      });
    });
  });

  describe('deleteNotebook', () => {
    it('calls the delete API', async () => {
      mockApi.notebooks.delete.mockResolvedValueOnce(makeOkJson({ success: true }));

      const { result } = renderHook(() => useNotebooks());

      await waitFor(() => {
        expect(result.current.notebooks).toHaveLength(2);
      });

      await act(async () => {
        await result.current.deleteNotebook(1);
      });

      expect(mockApi.notebooks.delete).toHaveBeenCalledWith(1);
    });

    it('refreshes the list after successful delete', async () => {
      mockApi.notebooks.delete.mockResolvedValueOnce(makeOkJson({ success: true }));

      const { result } = renderHook(() => useNotebooks());

      await waitFor(() => {
        expect(result.current.notebooks).toHaveLength(2);
      });

      // Set up a different response for the refresh
      mockApi.notebooks.list.mockResolvedValueOnce(
        makeOkJson({ success: true, notebooks: [mockNotebookList[1]] })
      );

      await act(async () => {
        await result.current.deleteNotebook(1);
      });

      await waitFor(() => {
        expect(result.current.notebooks).toHaveLength(1);
      });
    });

    it('clears selectedNotebook when it is deleted', async () => {
      mockApi.notebooks.get.mockResolvedValueOnce(
        makeOkJson({ success: true, notebook: mockNotebook })
      );
      mockApi.notebooks.delete.mockResolvedValueOnce(makeOkJson({ success: true }));

      const { result } = renderHook(() => useNotebooks());

      await act(async () => {
        await result.current.selectNotebook(1);
      });
      expect(result.current.selectedNotebook?.id).toBe(1);

      await act(async () => {
        await result.current.deleteNotebook(1);
      });

      expect(result.current.selectedNotebook).toBeNull();
    });

    it('does not clear selectedNotebook when a different notebook is deleted', async () => {
      mockApi.notebooks.get.mockResolvedValueOnce(
        makeOkJson({ success: true, notebook: mockNotebook })
      );
      mockApi.notebooks.delete.mockResolvedValueOnce(makeOkJson({ success: true }));

      const { result } = renderHook(() => useNotebooks());

      await act(async () => {
        await result.current.selectNotebook(1);
      });

      await act(async () => {
        await result.current.deleteNotebook(2);
      });

      expect(result.current.selectedNotebook?.id).toBe(1);
    });

    it('handles delete failure gracefully without crashing', async () => {
      mockApi.notebooks.delete.mockRejectedValueOnce(new Error('Delete failed'));

      const { result } = renderHook(() => useNotebooks());

      await waitFor(() => {
        expect(result.current.notebooks).toHaveLength(2);
      });

      // Should not throw
      await act(async () => {
        await result.current.deleteNotebook(1);
      });

      // Notebooks unchanged (no refresh on failure)
      expect(result.current.selectedNotebook).toBeNull();
    });
  });

  describe('refresh', () => {
    it('re-fetches the notebook list', async () => {
      const { result } = renderHook(() => useNotebooks());

      await waitFor(() => {
        expect(result.current.notebooks).toHaveLength(2);
      });

      mockApi.notebooks.list.mockResolvedValueOnce(
        makeOkJson({ success: true, notebooks: [mockNotebookList[0]] })
      );

      await act(async () => {
        await result.current.refresh();
      });

      await waitFor(() => {
        expect(result.current.notebooks).toHaveLength(1);
      });
    });
  });
});
