import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { useGitStatus } from '@/hooks/git/useGitStatus';

const mockProject = {
  id: 'proj-1',
  name: 'my-project',
  displayName: 'My Project',
  path: '/home/user/project',
  type: 'workspace' as const,
  created_at: new Date().toISOString(),
  sessions: [],
};

const makeGitOps = (
  overrides: Partial<{
    fetchGitStatus: ReturnType<typeof vi.fn>;
    fetchBranches: ReturnType<typeof vi.fn>;
    fetchRemoteStatus: ReturnType<typeof vi.fn>;
    fetchFileDiff: ReturnType<typeof vi.fn>;
  }> = {}
) =>
  ({
    fetchGitStatus: vi.fn().mockResolvedValue(null),
    fetchBranches: vi.fn().mockResolvedValue([]),
    fetchRemoteStatus: vi.fn().mockResolvedValue(null),
    fetchFileDiff: vi.fn().mockResolvedValue(null),
    ...overrides,
  }) as unknown as Parameters<typeof useGitStatus>[1];

describe('useGitStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('initial state', () => {
    it('returns initial empty state', async () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitStatus(null, gitOps, 'changes'));

      expect(result.current.gitStatus).toBeNull();
      expect(result.current.gitDiff).toEqual({});
      expect(result.current.currentBranch).toBe('');
      expect(result.current.branches).toEqual([]);
      expect(result.current.selectedFiles.size).toBe(0);
      expect(result.current.expandedFiles.size).toBe(0);
      expect(result.current.remoteStatus).toBeNull();
    });
  });

  describe('loadGitData', () => {
    it('loads git status and updates state', async () => {
      const gitStatus = {
        branch: 'main',
        modified: ['file1.ts'],
        added: ['file2.ts'],
        deleted: [],
        untracked: [],
      };
      const gitOps = makeGitOps({
        fetchGitStatus: vi.fn().mockResolvedValue(gitStatus),
        fetchBranches: vi.fn().mockResolvedValue(['main', 'develop']),
        fetchRemoteStatus: vi.fn().mockResolvedValue({ ahead: 0, behind: 0 }),
      });

      const { result } = renderHook(() => useGitStatus(mockProject, gitOps, 'changes'));

      await waitFor(() => {
        expect(result.current.gitStatus).toEqual(gitStatus);
      });

      expect(result.current.currentBranch).toBe('main');
      expect(result.current.branches).toEqual(['main', 'develop']);
      expect(result.current.selectedFiles.has('file1.ts')).toBe(true);
      expect(result.current.selectedFiles.has('file2.ts')).toBe(true);
    });

    it('auto-selects all changed files on load', async () => {
      const gitStatus = {
        branch: 'main',
        modified: ['m.ts'],
        added: ['a.ts'],
        deleted: ['d.ts'],
        untracked: ['u.ts'],
      };
      const gitOps = makeGitOps({
        fetchGitStatus: vi.fn().mockResolvedValue(gitStatus),
        fetchBranches: vi.fn().mockResolvedValue([]),
        fetchRemoteStatus: vi.fn().mockResolvedValue(null),
      });

      const { result } = renderHook(() => useGitStatus(mockProject, gitOps, 'changes'));

      await waitFor(() => {
        expect(result.current.selectedFiles.size).toBe(4);
      });
    });

    it('handles null status gracefully', async () => {
      const gitOps = makeGitOps({
        fetchGitStatus: vi.fn().mockResolvedValue(null),
        fetchBranches: vi.fn().mockResolvedValue(['main']),
        fetchRemoteStatus: vi.fn().mockResolvedValue(null),
      });

      const { result } = renderHook(() => useGitStatus(mockProject, gitOps, 'changes'));

      await waitFor(() => {
        expect(result.current.branches).toEqual(['main']);
      });

      expect(result.current.gitStatus).toBeNull();
    });

    it('does not load git data when project is null', async () => {
      const gitOps = makeGitOps();
      renderHook(() => useGitStatus(null, gitOps, 'changes'));

      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });

      expect(gitOps.fetchGitStatus).not.toHaveBeenCalled();
    });
  });

  describe('file selection', () => {
    it('toggleFileSelected adds file to selection', () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitStatus(null, gitOps, 'changes'));

      act(() => {
        result.current.toggleFileSelected('file.ts');
      });

      expect(result.current.selectedFiles.has('file.ts')).toBe(true);
    });

    it('toggleFileSelected removes file from selection', () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitStatus(null, gitOps, 'changes'));

      act(() => {
        result.current.toggleFileSelected('file.ts');
      });
      act(() => {
        result.current.toggleFileSelected('file.ts');
      });

      expect(result.current.selectedFiles.has('file.ts')).toBe(false);
    });

    it('selectAllFiles selects all files from gitStatus', () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitStatus(null, gitOps, 'changes'));

      act(() => {
        result.current.setGitStatus({
          modified: ['a.ts', 'b.ts'],
          added: ['c.ts'],
          deleted: [],
          untracked: [],
        });
      });

      act(() => {
        result.current.selectAllFiles();
      });

      expect(result.current.selectedFiles.size).toBe(3);
      expect(result.current.selectedFiles.has('a.ts')).toBe(true);
      expect(result.current.selectedFiles.has('b.ts')).toBe(true);
      expect(result.current.selectedFiles.has('c.ts')).toBe(true);
    });

    it('deselectAllFiles clears all selections', () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitStatus(null, gitOps, 'changes'));

      act(() => {
        result.current.setSelectedFiles(new Set(['a.ts', 'b.ts']));
      });

      act(() => {
        result.current.deselectAllFiles();
      });

      expect(result.current.selectedFiles.size).toBe(0);
    });

    it('selectAllFiles does nothing when gitStatus is null', () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitStatus(null, gitOps, 'changes'));

      act(() => {
        result.current.selectAllFiles();
      });

      expect(result.current.selectedFiles.size).toBe(0);
    });
  });

  describe('file expansion', () => {
    it('toggleFileExpanded adds file to expanded set', () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitStatus(null, gitOps, 'changes'));

      act(() => {
        result.current.toggleFileExpanded('file.ts');
      });

      expect(result.current.expandedFiles.has('file.ts')).toBe(true);
    });

    it('toggleFileExpanded removes file from expanded set', () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitStatus(null, gitOps, 'changes'));

      act(() => {
        result.current.toggleFileExpanded('file.ts');
      });
      act(() => {
        result.current.toggleFileExpanded('file.ts');
      });

      expect(result.current.expandedFiles.has('file.ts')).toBe(false);
    });
  });

  describe('fetchDiffForFile', () => {
    it('stores diff when fetchFileDiff returns content', async () => {
      const gitOps = makeGitOps({
        fetchFileDiff: vi.fn().mockResolvedValue('diff content'),
      });
      const { result } = renderHook(() => useGitStatus(null, gitOps, 'changes'));

      await act(async () => {
        await result.current.fetchDiffForFile('file.ts');
      });

      expect(result.current.gitDiff['file.ts']).toBe('diff content');
    });

    it('does not update gitDiff when diff is null', async () => {
      const gitOps = makeGitOps({
        fetchFileDiff: vi.fn().mockResolvedValue(null),
      });
      const { result } = renderHook(() => useGitStatus(null, gitOps, 'changes'));

      await act(async () => {
        await result.current.fetchDiffForFile('file.ts');
      });

      expect(result.current.gitDiff['file.ts']).toBeUndefined();
    });
  });

  describe('handleFileOperationSuccess', () => {
    it('removes file from selection and reloads data', async () => {
      const gitOps = makeGitOps({
        fetchGitStatus: vi.fn().mockResolvedValue(null),
        fetchBranches: vi.fn().mockResolvedValue([]),
        fetchRemoteStatus: vi.fn().mockResolvedValue(null),
      });
      const { result } = renderHook(() => useGitStatus(null, gitOps, 'changes'));

      act(() => {
        result.current.setSelectedFiles(new Set(['file.ts', 'other.ts']));
      });

      await act(async () => {
        result.current.handleFileOperationSuccess('file.ts');
      });

      expect(result.current.selectedFiles.has('file.ts')).toBe(false);
      expect(result.current.selectedFiles.has('other.ts')).toBe(true);
    });
  });
});
