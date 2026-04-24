import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useSidebarState } from '@/hooks/useSidebar';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('useSidebarState', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  describe('initial state', () => {
    it('returns correct initial values', () => {
      const { result } = renderHook(() => useSidebarState());

      expect(result.current.expandedProjects).toBeInstanceOf(Set);
      expect(result.current.expandedProjects.size).toBe(0);
      expect(result.current.editingProject).toBeNull();
      expect(result.current.showNewProject).toBe(false);
      expect(result.current.editingName).toBe('');
      expect(result.current.projectSortOrder).toBe('name');
      expect(result.current.isRefreshing).toBe(false);
      expect(result.current.editingSession).toBeNull();
      expect(result.current.editingSessionName).toBe('');
      expect(result.current.generatingSummary).toEqual({});
      expect(result.current.searchFilter).toBe('');
      expect(result.current.deletingProjects).toBeInstanceOf(Set);
      expect(result.current.deletingProjects.size).toBe(0);
      expect(result.current.deleteConfirmation).toBeNull();
      expect(result.current.sessionDeleteConfirmation).toBeNull();
      expect(result.current.deleteAllSessionsConfirmation).toBeNull();
      expect(result.current.contextMenu).toBeNull();
      expect(result.current.copyToast).toBeNull();
      expect(result.current.providerFilter).toBe('all');
    });

    it('loads searchFilter from localStorage', () => {
      localStorage.setItem('sidebar-search-filter', 'my search');

      const { result } = renderHook(() => useSidebarState());

      expect(result.current.searchFilter).toBe('my search');
    });

    it('loads providerFilter from localStorage when valid', () => {
      localStorage.setItem('sidebar-provider-filter', 'claude');

      const { result } = renderHook(() => useSidebarState());

      expect(result.current.providerFilter).toBe('claude');
    });

    it('defaults providerFilter to "all" for invalid stored value', () => {
      localStorage.setItem('sidebar-provider-filter', 'invalid-provider');

      const { result } = renderHook(() => useSidebarState());

      expect(result.current.providerFilter).toBe('all');
    });

    it('defaults providerFilter to "all" when localStorage throws', () => {
      const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => {
        if (key === 'sidebar-provider-filter') throw new Error('Storage error');
        return null;
      });

      const { result } = renderHook(() => useSidebarState());

      expect(result.current.providerFilter).toBe('all');
      getItemSpy.mockRestore();
    });

    it('defaults searchFilter to "" when localStorage throws', () => {
      const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => {
        if (key === 'sidebar-search-filter') throw new Error('Storage error');
        return null;
      });

      const { result } = renderHook(() => useSidebarState());

      expect(result.current.searchFilter).toBe('');
      getItemSpy.mockRestore();
    });
  });

  describe('state setters', () => {
    it('setExpandedProjects updates expandedProjects', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setExpandedProjects(new Set(['project-a', 'project-b']));
      });

      expect(result.current.expandedProjects.has('project-a')).toBe(true);
      expect(result.current.expandedProjects.has('project-b')).toBe(true);
    });

    it('setEditingProject updates editingProject', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setEditingProject('project-abc');
      });

      expect(result.current.editingProject).toBe('project-abc');
    });

    it('setShowNewProject toggles showNewProject', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setShowNewProject(true);
      });

      expect(result.current.showNewProject).toBe(true);
    });

    it('setEditingName updates editingName', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setEditingName('New Project Name');
      });

      expect(result.current.editingName).toBe('New Project Name');
    });

    it('setProjectSortOrder updates projectSortOrder', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setProjectSortOrder('date');
      });

      expect(result.current.projectSortOrder).toBe('date');
    });

    it('setIsRefreshing updates isRefreshing', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setIsRefreshing(true);
      });

      expect(result.current.isRefreshing).toBe(true);
    });

    it('setEditingSession updates editingSession', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setEditingSession('session-123');
      });

      expect(result.current.editingSession).toBe('session-123');
    });

    it('setEditingSessionName updates editingSessionName', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setEditingSessionName('My Session');
      });

      expect(result.current.editingSessionName).toBe('My Session');
    });

    it('setGeneratingSummary updates generatingSummary', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setGeneratingSummary({ 'session-1': true });
      });

      expect(result.current.generatingSummary).toEqual({ 'session-1': true });
    });

    it('setDeletingProjects updates deletingProjects', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setDeletingProjects(new Set(['project-x']));
      });

      expect(result.current.deletingProjects.has('project-x')).toBe(true);
    });

    it('setDeleteConfirmation updates deleteConfirmation', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setDeleteConfirmation({
          project: { name: 'proj', path: '/path' } as unknown as Parameters<
            typeof result.current.setDeleteConfirmation
          >[0] extends infer T
            ? T
            : never,
          sessionCount: 3,
        } as unknown as Parameters<typeof result.current.setDeleteConfirmation>[0] extends infer T
          ? T
          : never);
      });

      expect(result.current.deleteConfirmation).not.toBeNull();
    });

    it('setSessionDeleteConfirmation updates sessionDeleteConfirmation', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setSessionDeleteConfirmation({
          projectName: 'My Project',
          sessionId: 'sess-1',
          sessionTitle: 'Session 1',
        });
      });

      expect(result.current.sessionDeleteConfirmation).toEqual({
        projectName: 'My Project',
        sessionId: 'sess-1',
        sessionTitle: 'Session 1',
      });
    });

    it('setContextMenu updates contextMenu', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setContextMenu({
          project: { name: 'proj', path: '/path' } as never,
          x: 100,
          y: 200,
        });
      });

      expect(result.current.contextMenu?.x).toBe(100);
      expect(result.current.contextMenu?.y).toBe(200);
    });

    it('setCopyToast updates copyToast', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setCopyToast({ message: 'Copied!' });
      });

      expect(result.current.copyToast?.message).toBe('Copied!');
    });
  });

  describe('localStorage persistence', () => {
    it('persists providerFilter to localStorage when changed', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setProviderFilter('cursor');
      });

      expect(localStorage.getItem('sidebar-provider-filter')).toBe('cursor');
    });

    it('persists searchFilter to localStorage when changed', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        result.current.setSearchFilter('test query');
      });

      expect(localStorage.getItem('sidebar-search-filter')).toBe('test query');
    });

    it('handles localStorage setItem errors gracefully', () => {
      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });

      const { result } = renderHook(() => useSidebarState());

      // Should not throw
      expect(() => {
        act(() => {
          result.current.setProviderFilter('codex');
        });
      }).not.toThrow();

      setItemSpy.mockRestore();
    });
  });

  describe('event listeners', () => {
    it('toggles showNewProject on "show-new-project" window event', () => {
      const { result } = renderHook(() => useSidebarState());

      expect(result.current.showNewProject).toBe(false);

      act(() => {
        window.dispatchEvent(new Event('show-new-project'));
      });

      expect(result.current.showNewProject).toBe(true);

      act(() => {
        window.dispatchEvent(new Event('show-new-project'));
      });

      expect(result.current.showNewProject).toBe(false);
    });

    it('removes "show-new-project" event listener on unmount', () => {
      const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener');

      const { unmount } = renderHook(() => useSidebarState());

      unmount();

      expect(removeEventListenerSpy).toHaveBeenCalledWith('show-new-project', expect.any(Function));
      removeEventListenerSpy.mockRestore();
    });

    it('loads projectSortOrder from claude-settings in localStorage', () => {
      localStorage.setItem('claude-settings', JSON.stringify({ projectSortOrder: 'date' }));

      const { result } = renderHook(() => useSidebarState());

      expect(result.current.projectSortOrder).toBe('date');
    });

    it('defaults projectSortOrder to "name" when settings missing', () => {
      const { result } = renderHook(() => useSidebarState());

      expect(result.current.projectSortOrder).toBe('name');
    });

    it('updates projectSortOrder on storage event for claude-settings', () => {
      const { result } = renderHook(() => useSidebarState());

      expect(result.current.projectSortOrder).toBe('name');

      act(() => {
        localStorage.setItem('claude-settings', JSON.stringify({ projectSortOrder: 'date' }));
        window.dispatchEvent(
          new StorageEvent('storage', {
            key: 'claude-settings',
            newValue: JSON.stringify({ projectSortOrder: 'date' }),
          })
        );
      });

      expect(result.current.projectSortOrder).toBe('date');
    });

    it('ignores storage events for other keys', () => {
      const { result } = renderHook(() => useSidebarState());

      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: 'other-key' }));
      });

      expect(result.current.projectSortOrder).toBe('name');
    });

    it('clears interval and removes storage listener on unmount', () => {
      const clearIntervalSpy = vi.spyOn(global, 'clearInterval');
      const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener');

      const { unmount } = renderHook(() => useSidebarState());

      unmount();

      expect(clearIntervalSpy).toHaveBeenCalled();
      expect(removeEventListenerSpy).toHaveBeenCalledWith('storage', expect.any(Function));

      clearIntervalSpy.mockRestore();
      removeEventListenerSpy.mockRestore();
    });

    it('periodically checks sort order when document has focus', () => {
      localStorage.setItem('claude-settings', JSON.stringify({ projectSortOrder: 'date' }));

      vi.spyOn(document, 'hasFocus').mockReturnValue(true);

      const { result } = renderHook(() => useSidebarState());

      // Initially loads from localStorage
      expect(result.current.projectSortOrder).toBe('date');

      // Change settings
      localStorage.setItem('claude-settings', JSON.stringify({ projectSortOrder: 'name' }));

      // Advance timer to trigger interval
      act(() => {
        vi.advanceTimersByTime(1001);
      });

      expect(result.current.projectSortOrder).toBe('name');
    });
  });

  describe('all valid provider filter values', () => {
    const validProviders = ['all', 'claude', 'cursor', 'codex', 'opencode'];

    validProviders.forEach((provider) => {
      it(`accepts "${provider}" as valid providerFilter from localStorage`, () => {
        localStorage.setItem('sidebar-provider-filter', provider);

        const { result } = renderHook(() => useSidebarState());

        expect(result.current.providerFilter).toBe(provider);
      });
    });
  });
});
