import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { usePathSuggestions } from '@/hooks/usePathSuggestions';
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
    browseFilesystem: vi.fn(),
  },
}));

vi.mock('@/components/ProjectCreationWizard', () => ({
  // PathSuggestion interface is just a type — no runtime mock needed
}));

const mockBrowseFilesystem = vi.mocked(api.browseFilesystem);

const makeResponse = (data: unknown, ok = true) => ({
  ok,
  json: vi.fn().mockResolvedValue(data),
});

const sampleSuggestions = [
  { name: 'project-a', path: '/home/user/project-a' },
  { name: 'project-b', path: '/home/user/project-b' },
  { name: 'project-c', path: '/home/user/project-c' },
];

describe('usePathSuggestions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe('initial state', () => {
    it('has empty pathSuggestions and showPathDropdown=false', () => {
      const { result } = renderHook(() => usePathSuggestions(''));

      expect(result.current.pathSuggestions).toEqual([]);
      expect(result.current.showPathDropdown).toBe(false);
    });

    it('does not fetch when path length <= 2', () => {
      renderHook(() => usePathSuggestions('ab'));

      expect(mockBrowseFilesystem).not.toHaveBeenCalled();
    });
  });

  describe('path suggestions loading', () => {
    it('fetches suggestions when path length > 2', async () => {
      mockBrowseFilesystem.mockResolvedValue(
        makeResponse({ suggestions: sampleSuggestions }) as unknown as Response
      );

      renderHook(() => usePathSuggestions('/home/user/pro'));

      await waitFor(() => {
        expect(mockBrowseFilesystem).toHaveBeenCalled();
      });
    });

    it('extracts parent directory from path for API call', async () => {
      mockBrowseFilesystem.mockResolvedValue(
        makeResponse({ suggestions: [] }) as unknown as Response
      );

      renderHook(() => usePathSuggestions('/home/user/proj'));

      await waitFor(() => {
        expect(mockBrowseFilesystem).toHaveBeenCalledWith('/home/user');
      });
    });

    it('uses ~ when no slash is found in path', async () => {
      mockBrowseFilesystem.mockResolvedValue(
        makeResponse({ suggestions: [] }) as unknown as Response
      );

      renderHook(() => usePathSuggestions('abc'));

      await waitFor(() => {
        expect(mockBrowseFilesystem).toHaveBeenCalledWith('~');
      });
    });

    it('filters suggestions based on input prefix', async () => {
      const suggestions = [
        { name: 'projects', path: '/home/user/projects' },
        { name: 'photos', path: '/home/user/photos' },
        { name: 'other', path: '/home/other/dir' },
      ];

      mockBrowseFilesystem.mockResolvedValue(makeResponse({ suggestions }) as unknown as Response);

      const { result } = renderHook(() => usePathSuggestions('/home/user/pro'));

      await waitFor(() => {
        expect(result.current.pathSuggestions.length).toBeGreaterThan(0);
      });

      // Only '/home/user/projects' starts with '/home/user/pro'
      expect(result.current.pathSuggestions).toHaveLength(1);
      expect(result.current.pathSuggestions[0].path).toBe('/home/user/projects');
    });

    it('excludes exact match from suggestions', async () => {
      const suggestions = [
        { name: 'user', path: '/home/user' },
        { name: 'user2', path: '/home/user2' },
      ];

      mockBrowseFilesystem.mockResolvedValue(makeResponse({ suggestions }) as unknown as Response);

      const { result } = renderHook(() => usePathSuggestions('/home/user'));

      await waitFor(() => {
        expect(mockBrowseFilesystem).toHaveBeenCalled();
      });

      // Exact match '/home/user' should be excluded
      const paths = result.current.pathSuggestions.map((s) => s.path);
      expect(paths).not.toContain('/home/user');
    });

    it('limits suggestions to 5', async () => {
      const manySuggestions = Array.from({ length: 10 }, (_, i) => ({
        name: `project-${i}`,
        path: `/home/user/project-${i}`,
      }));

      mockBrowseFilesystem.mockResolvedValue(
        makeResponse({ suggestions: manySuggestions }) as unknown as Response
      );

      const { result } = renderHook(() => usePathSuggestions('/home/user/proj'));

      await waitFor(() => {
        expect(result.current.pathSuggestions.length).toBeGreaterThan(0);
      });

      expect(result.current.pathSuggestions.length).toBeLessThanOrEqual(5);
    });

    it('sets showPathDropdown=true when suggestions exist', async () => {
      mockBrowseFilesystem.mockResolvedValue(
        makeResponse({ suggestions: sampleSuggestions }) as unknown as Response
      );

      const { result } = renderHook(() => usePathSuggestions('/home/user/pro'));

      await waitFor(() => {
        expect(result.current.showPathDropdown).toBe(true);
      });
    });

    it('sets showPathDropdown=false when no matching suggestions', async () => {
      mockBrowseFilesystem.mockResolvedValue(
        makeResponse({
          suggestions: [{ name: 'other', path: '/other/path' }],
        }) as unknown as Response
      );

      const { result } = renderHook(() => usePathSuggestions('/home/user/pro'));

      await waitFor(() => {
        expect(mockBrowseFilesystem).toHaveBeenCalled();
      });

      expect(result.current.showPathDropdown).toBe(false);
    });
  });

  describe('path clearing', () => {
    it('clears suggestions when path becomes <= 2 chars', async () => {
      mockBrowseFilesystem.mockResolvedValue(
        makeResponse({ suggestions: sampleSuggestions }) as unknown as Response
      );

      const { result, rerender } = renderHook(({ path }) => usePathSuggestions(path), {
        initialProps: { path: '/home/user/pro' },
      });

      await waitFor(() => {
        expect(result.current.pathSuggestions.length).toBeGreaterThan(0);
      });

      rerender({ path: 'ab' });

      await waitFor(() => {
        expect(result.current.pathSuggestions).toEqual([]);
        expect(result.current.showPathDropdown).toBe(false);
      });
    });
  });

  describe('error handling', () => {
    it('handles API errors gracefully', async () => {
      mockBrowseFilesystem.mockRejectedValue(new Error('API error'));

      const { result } = renderHook(() => usePathSuggestions('/home/user/pro'));

      await waitFor(() => {
        expect(mockBrowseFilesystem).toHaveBeenCalled();
      });

      // Should not throw and should have empty suggestions
      expect(result.current.pathSuggestions).toEqual([]);
    });

    it('handles missing suggestions in response', async () => {
      mockBrowseFilesystem.mockResolvedValue(makeResponse({}) as unknown as Response);

      const { result } = renderHook(() => usePathSuggestions('/home/user/pro'));

      await waitFor(() => {
        expect(mockBrowseFilesystem).toHaveBeenCalled();
      });

      expect(result.current.pathSuggestions).toEqual([]);
    });
  });

  describe('selectPathSuggestion', () => {
    it('calls setWorkspacePath with suggestion path and hides dropdown', async () => {
      mockBrowseFilesystem.mockResolvedValue(
        makeResponse({ suggestions: sampleSuggestions }) as unknown as Response
      );

      const { result } = renderHook(() => usePathSuggestions('/home/user/pro'));

      await waitFor(() => {
        expect(result.current.showPathDropdown).toBe(true);
      });

      const setWorkspacePath = vi.fn();
      act(() => {
        result.current.selectPathSuggestion(sampleSuggestions[0], setWorkspacePath);
      });

      expect(setWorkspacePath).toHaveBeenCalledWith('/home/user/project-a');
      expect(result.current.showPathDropdown).toBe(false);
    });
  });

  describe('setShowPathDropdown', () => {
    it('allows manual control of dropdown visibility', () => {
      const { result } = renderHook(() => usePathSuggestions(''));

      expect(result.current.showPathDropdown).toBe(false);

      act(() => {
        result.current.setShowPathDropdown(true);
      });

      expect(result.current.showPathDropdown).toBe(true);

      act(() => {
        result.current.setShowPathDropdown(false);
      });

      expect(result.current.showPathDropdown).toBe(false);
    });
  });

  describe('case insensitive matching', () => {
    it('matches suggestions case-insensitively', async () => {
      const suggestions = [{ name: 'Projects', path: '/home/user/Projects' }];

      mockBrowseFilesystem.mockResolvedValue(makeResponse({ suggestions }) as unknown as Response);

      const { result } = renderHook(() => usePathSuggestions('/home/user/pro'));

      await waitFor(() => {
        expect(result.current.pathSuggestions.length).toBeGreaterThan(0);
      });

      expect(result.current.pathSuggestions[0].path).toBe('/home/user/Projects');
    });
  });
});
