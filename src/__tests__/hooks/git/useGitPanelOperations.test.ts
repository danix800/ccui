import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useGitPanelOperations } from '@/hooks/git/useGitPanelOperations';

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

Object.defineProperty(window, 'localStorage', { value: localStorageMock });

const makeGitOps = (
  overrides: Partial<{
    switchBranch: ReturnType<typeof vi.fn>;
    createBranch: ReturnType<typeof vi.fn>;
    fetchRecentCommits: ReturnType<typeof vi.fn>;
    handleCommit: ReturnType<typeof vi.fn>;
    createInitialCommit: ReturnType<typeof vi.fn>;
    generateCommitMessage: ReturnType<typeof vi.fn>;
    fetchCommitDiff: ReturnType<typeof vi.fn>;
  }> = {}
) =>
  ({
    switchBranch: vi.fn().mockResolvedValue(true),
    createBranch: vi.fn().mockResolvedValue(true),
    fetchRecentCommits: vi.fn().mockResolvedValue([]),
    handleCommit: vi.fn().mockResolvedValue(true),
    createInitialCommit: vi.fn().mockResolvedValue(true),
    generateCommitMessage: vi.fn().mockResolvedValue(null),
    fetchCommitDiff: vi.fn().mockResolvedValue(null),
    ...overrides,
  }) as unknown as Parameters<typeof useGitPanelOperations>[0];

describe('useGitPanelOperations', () => {
  let loadGitData: ReturnType<typeof vi.fn<() => Promise<void>>>;

  beforeEach(() => {
    loadGitData = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    localStorageMock.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('initial state', () => {
    it('returns initial branch state', () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      expect(result.current.showBranchDropdown).toBe(false);
      expect(result.current.showNewBranchModal).toBe(false);
      expect(result.current.newBranchName).toBe('');
    });

    it('returns initial commit state', () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      expect(result.current.commitMessage).toBe('');
      expect(result.current.recentCommits).toEqual([]);
      expect(result.current.expandedCommits).toEqual(new Set());
      expect(result.current.commitDiffs).toEqual({});
    });

    it('defaults to claude provider from localStorage', () => {
      localStorageMock.setItem('selected-provider', 'openai');
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));
      expect(result.current.provider).toBe('openai');
    });

    it('defaults to "claude" when no provider in localStorage', () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));
      expect(result.current.provider).toBe('claude');
    });
  });

  describe('branch operations', () => {
    it('openNewBranchModal sets showNewBranchModal to true', () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      act(() => {
        result.current.openNewBranchModal();
      });

      expect(result.current.showNewBranchModal).toBe(true);
      expect(result.current.showBranchDropdown).toBe(false);
    });

    it('closeNewBranchModal clears modal state', () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      act(() => {
        result.current.openNewBranchModal();
        result.current.setNewBranchName('my-branch');
      });

      act(() => {
        result.current.closeNewBranchModal();
      });

      expect(result.current.showNewBranchModal).toBe(false);
      expect(result.current.newBranchName).toBe('');
    });

    it('handleSwitchBranch calls gitOps.switchBranch and refreshes', async () => {
      const switchBranch = vi.fn().mockResolvedValue(true);
      const gitOps = makeGitOps({ switchBranch });
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      const setCurrentBranch = vi.fn();
      await act(async () => {
        await result.current.handleSwitchBranch('main', setCurrentBranch);
      });

      expect(switchBranch).toHaveBeenCalledWith('main');
      expect(setCurrentBranch).toHaveBeenCalledWith('main');
      expect(loadGitData).toHaveBeenCalled();
      expect(result.current.showBranchDropdown).toBe(false);
    });

    it('handleSwitchBranch returns false on failure', async () => {
      const gitOps = makeGitOps({ switchBranch: vi.fn().mockResolvedValue(false) });
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.handleSwitchBranch('bad-branch', vi.fn());
      });

      expect(success).toBe(false);
    });

    it('handleCreateBranch returns false when branch name is empty', async () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.handleCreateBranch(vi.fn());
      });

      expect(success).toBe(false);
      expect(gitOps.createBranch).not.toHaveBeenCalled();
    });

    it('handleCreateBranch creates branch when name is set', async () => {
      const createBranch = vi.fn().mockResolvedValue(true);
      const gitOps = makeGitOps({ createBranch });
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      act(() => {
        result.current.setNewBranchName('new-feature');
      });

      const setCurrentBranch = vi.fn();
      await act(async () => {
        await result.current.handleCreateBranch(setCurrentBranch);
      });

      expect(createBranch).toHaveBeenCalledWith('new-feature');
      expect(setCurrentBranch).toHaveBeenCalledWith('new-feature');
    });
  });

  describe('commit operations', () => {
    it('loadCommitHistory fetches commits', async () => {
      const mockCommits = [
        { hash: 'abc', message: 'First commit', author: 'Dev', date: '2024-01-01' },
      ];
      const gitOps = makeGitOps({
        fetchRecentCommits: vi.fn().mockResolvedValue(mockCommits),
      });
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      await act(async () => {
        await result.current.loadCommitHistory();
      });

      expect(result.current.recentCommits).toEqual(mockCommits);
    });

    it('handleCommit returns false when message is empty', async () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.handleCommit(new Set(['file.ts']));
      });

      expect(success).toBe(false);
      expect(gitOps.handleCommit).not.toHaveBeenCalled();
    });

    it('handleCommit returns false when selectedFiles is empty', async () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      act(() => {
        result.current.setCommitMessage('My commit');
      });

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.handleCommit(new Set());
      });

      expect(success).toBe(false);
    });

    it('handleCommit succeeds with message and files', async () => {
      const handleCommitMock = vi.fn().mockResolvedValue(true);
      const gitOps = makeGitOps({ handleCommit: handleCommitMock });
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      act(() => {
        result.current.setCommitMessage('My commit');
      });

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.handleCommit(new Set(['file.ts']));
      });

      expect(success).toBe(true);
      expect(result.current.commitMessage).toBe('');
      expect(loadGitData).toHaveBeenCalled();
    });

    it('handleGenerateCommitMessage sets message when successful', async () => {
      const gitOps = makeGitOps({
        generateCommitMessage: vi.fn().mockResolvedValue('Generated commit message'),
      });
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.handleGenerateCommitMessage(new Set(['file.ts']));
      });

      expect(success).toBe(true);
      expect(result.current.commitMessage).toBe('Generated commit message');
    });

    it('handleGenerateCommitMessage returns false when null response', async () => {
      const gitOps = makeGitOps({
        generateCommitMessage: vi.fn().mockResolvedValue(null),
      });
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.handleGenerateCommitMessage(new Set(['file.ts']));
      });

      expect(success).toBe(false);
    });

    it('toggleCommitExpanded adds commit to expanded set', () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      act(() => {
        result.current.toggleCommitExpanded('abc123');
      });

      expect(result.current.expandedCommits.has('abc123')).toBe(true);
    });

    it('toggleCommitExpanded removes commit from expanded set', () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      act(() => {
        result.current.toggleCommitExpanded('abc123');
      });
      act(() => {
        result.current.toggleCommitExpanded('abc123');
      });

      expect(result.current.expandedCommits.has('abc123')).toBe(false);
    });

    it('fetchCommitDiff stores diff when available', async () => {
      const gitOps = makeGitOps({
        fetchCommitDiff: vi.fn().mockResolvedValue('diff content here'),
      });
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      await act(async () => {
        await result.current.fetchCommitDiff('abc123');
      });

      expect(result.current.commitDiffs['abc123']).toBe('diff content here');
    });

    it('hasMoreCommits is true when commits fill a page', async () => {
      const commits = Array.from({ length: 10 }, (_, i) => ({
        hash: `hash${i}`,
        message: `commit ${i}`,
        author: 'Dev',
        date: '2024-01-01',
      }));
      const gitOps = makeGitOps({
        fetchRecentCommits: vi.fn().mockResolvedValue(commits),
      });
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      await act(async () => {
        await result.current.loadCommitHistory();
      });

      expect(result.current.hasMoreCommits).toBe(true);
    });

    it('handleCreateInitialCommit calls gitOps and refreshes', async () => {
      const createInitialCommit = vi.fn().mockResolvedValue(true);
      const gitOps = makeGitOps({ createInitialCommit });
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.handleCreateInitialCommit();
      });

      expect(success).toBe(true);
      expect(createInitialCommit).toHaveBeenCalled();
      expect(loadGitData).toHaveBeenCalled();
    });
  });

  describe('dropdown ref', () => {
    it('exposes dropdownRef', () => {
      const gitOps = makeGitOps();
      const { result } = renderHook(() => useGitPanelOperations(gitOps, loadGitData));
      expect(result.current.dropdownRef).toBeDefined();
    });
  });
});
