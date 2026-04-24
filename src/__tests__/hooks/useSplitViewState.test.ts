import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useSplitViewState } from '@/hooks/useSplitViewState';

import type { ProjectViewModel, SessionListItem } from '@shared/models';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const STORAGE_KEY = 'split-view-state';

function makeProject(
  name: string,
  path: string,
  sessions: SessionListItem[] = []
): ProjectViewModel {
  return { name, path, sessions } as unknown as ProjectViewModel;
}

function makeSession(id: string): SessionListItem {
  return { id } as unknown as SessionListItem;
}

const defaultProject = makeProject('project-a', '/path/a');
const defaultSession = makeSession('session-1');

describe('useSplitViewState', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
  });

  describe('initial state with no saved state', () => {
    it('initializes with 1x1 grid and single panel', () => {
      const { result } = renderHook(() =>
        useSplitViewState(defaultProject, defaultSession, [], false)
      );

      expect(result.current.gridRows).toBe(1);
      expect(result.current.gridColumns).toBe(1);
      expect(result.current.panels).toHaveLength(1);
      expect(result.current.panels[0]).toHaveLength(1);
      expect(result.current.focusedPanelId).toBe('panel-0-0');
    });

    it('initializes panel with selected project and session', () => {
      const { result } = renderHook(() =>
        useSplitViewState(defaultProject, defaultSession, [], false)
      );

      expect(result.current.panels[0][0].project).toEqual(defaultProject);
      expect(result.current.panels[0][0].session).toEqual(defaultSession);
    });

    it('initializes panel with null project and session when both are null', () => {
      const { result } = renderHook(() => useSplitViewState(null, null, [], false));

      expect(result.current.panels[0][0].project).toBeNull();
      expect(result.current.panels[0][0].session).toBeNull();
    });
  });

  describe('initial state with saved state', () => {
    it('restores grid dimensions from localStorage', () => {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          gridRows: 2,
          gridColumns: 3,
          panels: [
            [
              { id: 'panel-0-0', projectName: null, sessionId: null },
              { id: 'panel-0-1', projectName: null, sessionId: null },
              { id: 'panel-0-2', projectName: null, sessionId: null },
            ],
            [
              { id: 'panel-1-0', projectName: null, sessionId: null },
              { id: 'panel-1-1', projectName: null, sessionId: null },
              { id: 'panel-1-2', projectName: null, sessionId: null },
            ],
          ],
          focusedPanelId: 'panel-1-1',
        })
      );

      const { result } = renderHook(() => useSplitViewState(null, null, [], false));

      expect(result.current.gridRows).toBe(2);
      expect(result.current.gridColumns).toBe(3);
      expect(result.current.focusedPanelId).toBe('panel-1-1');
    });

    it('restores panels with project/session data from projects list', () => {
      const session = makeSession('sess-a');
      const project = makeProject('project-a', '/path/a', [session]);

      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          gridRows: 1,
          gridColumns: 1,
          panels: [[{ id: 'panel-0-0', projectName: 'project-a', sessionId: 'sess-a' }]],
          focusedPanelId: 'panel-0-0',
        })
      );

      const { result } = renderHook(() => useSplitViewState(null, null, [project], false));

      expect(result.current.panels[0][0].project).toEqual(project);
      expect(result.current.panels[0][0].session).toEqual(session);
    });

    it('handles null projectName gracefully in saved state', () => {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          gridRows: 1,
          gridColumns: 1,
          panels: [[{ id: 'panel-0-0', projectName: null, sessionId: null }]],
          focusedPanelId: 'panel-0-0',
        })
      );

      const { result } = renderHook(() => useSplitViewState(null, null, [], false));

      expect(result.current.panels[0][0].project).toBeNull();
      expect(result.current.panels[0][0].session).toBeNull();
    });

    it('handles invalid JSON in localStorage gracefully', () => {
      localStorage.setItem(STORAGE_KEY, 'not-valid-json{{{');

      const { result } = renderHook(() =>
        useSplitViewState(defaultProject, defaultSession, [], false)
      );

      // Falls back to defaults
      expect(result.current.gridRows).toBe(1);
      expect(result.current.gridColumns).toBe(1);
    });
  });

  describe('setGridRows and setGridColumns', () => {
    it('setGridRows updates grid rows', () => {
      const { result } = renderHook(() => useSplitViewState(null, null, [], false));

      act(() => {
        result.current.setGridRows(2);
      });

      expect(result.current.gridRows).toBe(2);
    });

    it('setGridColumns updates grid columns', () => {
      const { result } = renderHook(() => useSplitViewState(null, null, [], false));

      act(() => {
        result.current.setGridColumns(3);
      });

      expect(result.current.gridColumns).toBe(3);
    });

    it('adding rows creates new panels', () => {
      const { result } = renderHook(() => useSplitViewState(null, null, [], false));

      act(() => {
        result.current.setGridRows(2);
      });

      expect(result.current.panels).toHaveLength(2);
      expect(result.current.panels[1]).toHaveLength(1);
    });

    it('adding columns creates new panels in each row', () => {
      const { result } = renderHook(() => useSplitViewState(null, null, [], false));

      act(() => {
        result.current.setGridColumns(2);
      });

      expect(result.current.panels[0]).toHaveLength(2);
    });

    it('reducing rows removes panels', () => {
      const { result } = renderHook(() => useSplitViewState(null, null, [], false));

      act(() => {
        result.current.setGridRows(3);
      });

      expect(result.current.panels).toHaveLength(3);

      act(() => {
        result.current.setGridRows(1);
      });

      expect(result.current.panels).toHaveLength(1);
    });

    it('reuses existing panels when grid changes', () => {
      const { result } = renderHook(() =>
        useSplitViewState(defaultProject, defaultSession, [], false)
      );

      const originalPanelId = result.current.panels[0][0].id;

      act(() => {
        result.current.setGridColumns(2);
      });

      // Original panel should be preserved
      expect(result.current.panels[0][0].id).toBe(originalPanelId);
      expect(result.current.panels[0][0].project).toEqual(defaultProject);
    });
  });

  describe('setPanels', () => {
    it('updates panels directly', () => {
      const { result } = renderHook(() => useSplitViewState(null, null, [], false));

      const newPanels = [
        [
          {
            id: 'custom-panel',
            project: defaultProject,
            session: defaultSession,
          },
        ],
      ];

      act(() => {
        result.current.setPanels(newPanels);
      });

      expect(result.current.panels[0][0].id).toBe('custom-panel');
    });

    it('supports functional updater', () => {
      const { result } = renderHook(() => useSplitViewState(null, null, [], false));

      act(() => {
        result.current.setPanels((prev) =>
          prev.map((row) => row.map((p) => ({ ...p, project: defaultProject })))
        );
      });

      expect(result.current.panels[0][0].project).toEqual(defaultProject);
    });
  });

  describe('setFocusedPanelId', () => {
    it('updates focusedPanelId', () => {
      const { result } = renderHook(() => useSplitViewState(null, null, [], false));

      act(() => {
        result.current.setFocusedPanelId('panel-1-2');
      });

      expect(result.current.focusedPanelId).toBe('panel-1-2');
    });
  });

  describe('state persistence to localStorage', () => {
    it('saves state when isSplitEnabled is true', () => {
      const { result } = renderHook(() => useSplitViewState(null, null, [], true));

      act(() => {
        result.current.setGridRows(2);
      });

      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      expect(saved.gridRows).toBe(2);
    });

    it('does not save state when isSplitEnabled is false', () => {
      const { result } = renderHook(() => useSplitViewState(null, null, [], false));

      act(() => {
        result.current.setGridRows(2);
      });

      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    });

    it('saves focusedPanelId in state', () => {
      const { result } = renderHook(() => useSplitViewState(null, null, [], true));

      act(() => {
        result.current.setFocusedPanelId('panel-1-0');
      });

      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      expect(saved.focusedPanelId).toBe('panel-1-0');
    });

    it('serializes panels with projectName and sessionId only', () => {
      const session = makeSession('sess-x');
      const project = makeProject('proj-x', '/path/x', [session]);

      renderHook(() => useSplitViewState(project, session, [project], true));

      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      expect(saved.panels[0][0]).toEqual({
        id: 'panel-0-0',
        projectName: 'proj-x',
        sessionId: 'sess-x',
      });
    });
  });

  describe('split view enable/disable behavior', () => {
    it('restores saved state when split view is enabled', () => {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          gridRows: 2,
          gridColumns: 2,
          panels: [
            [
              { id: 'p-0-0', projectName: null, sessionId: null },
              { id: 'p-0-1', projectName: null, sessionId: null },
            ],
            [
              { id: 'p-1-0', projectName: null, sessionId: null },
              { id: 'p-1-1', projectName: null, sessionId: null },
            ],
          ],
          focusedPanelId: 'p-1-1',
        })
      );

      const { result, rerender } = renderHook(
        ({ isSplitEnabled }) => useSplitViewState(null, null, [], isSplitEnabled),
        { initialProps: { isSplitEnabled: false } }
      );

      expect(result.current.gridRows).toBe(2); // loaded from localStorage initially

      act(() => {
        rerender({ isSplitEnabled: true });
      });

      // Should have restored the saved grid
      expect(result.current.gridRows).toBe(2);
      expect(result.current.gridColumns).toBe(2);
      expect(result.current.focusedPanelId).toBe('p-1-1');
    });

    it('uses current selection when enabling with empty localStorage and default 1x1 state', () => {
      // No pre-existing saved state, start with isSplitEnabled=false in default 1x1 state
      const { result, rerender } = renderHook(
        ({ isSplitEnabled }) =>
          useSplitViewState(defaultProject, defaultSession, [], isSplitEnabled),
        { initialProps: { isSplitEnabled: false } }
      );

      expect(result.current.gridRows).toBe(1);
      expect(result.current.gridColumns).toBe(1);

      // Enable split view - the save effect runs first, saving current 1x1 state,
      // then enable/disable effect restores it
      act(() => {
        rerender({ isSplitEnabled: true });
      });

      // State is preserved (save effect saves 1x1, enable effect restores 1x1)
      expect(result.current.gridRows).toBe(1);
      expect(result.current.gridColumns).toBe(1);
      expect(result.current.panels[0][0].project).toEqual(defaultProject);
      expect(result.current.panels[0][0].session).toEqual(defaultSession);
    });
  });

  describe('project restoration on load', () => {
    it('restores panels when projects are loaded after initial render', () => {
      const session = makeSession('sess-1');
      const project = makeProject('proj-1', '/path/1', [session]);

      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          gridRows: 1,
          gridColumns: 1,
          panels: [[{ id: 'panel-0-0', projectName: 'proj-1', sessionId: 'sess-1' }]],
          focusedPanelId: 'panel-0-0',
        })
      );

      const { result, rerender } = renderHook(
        ({ projects }) => useSplitViewState(null, null, projects, false),
        { initialProps: { projects: [] as ProjectViewModel[] } }
      );

      // Initially no projects
      expect(result.current.panels[0][0].project).toBeNull();

      // Projects become available
      act(() => {
        rerender({ projects: [project] });
      });

      expect(result.current.panels[0][0].project).toEqual(project);
      expect(result.current.panels[0][0].session).toEqual(session);
    });
  });
});
