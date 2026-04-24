import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { usePanelManagement } from '@/hooks/usePanelManagement';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

type Panel = {
  id: string;
  project: { name: string; path: string } | null;
  session: { id: string; projectPath: string } | null;
};

function makePanel(
  id: string,
  project: Panel['project'] = null,
  session: Panel['session'] = null
): Panel {
  return { id, project, session };
}

describe('usePanelManagement', () => {
  let setGridRows: ReturnType<typeof vi.fn>;
  let setGridColumns: ReturnType<typeof vi.fn>;
  let setPanels: ReturnType<typeof vi.fn>;
  let setFocusedPanelId: ReturnType<typeof vi.fn>;
  let onSplitChange: ReturnType<typeof vi.fn>;

  let gridRows: number;
  let gridColumns: number;

  beforeEach(() => {
    vi.clearAllMocks();
    gridRows = 1;
    gridColumns = 1;

    setGridRows = vi.fn((update: number | ((prev: number) => number)) => {
      if (typeof update === 'function') {
        gridRows = update(gridRows);
      } else {
        gridRows = update;
      }
    });
    setGridColumns = vi.fn((update: number | ((prev: number) => number)) => {
      if (typeof update === 'function') {
        gridColumns = update(gridColumns);
      } else {
        gridColumns = update;
      }
    });
    setPanels = vi.fn();
    setFocusedPanelId = vi.fn();
    onSplitChange = vi.fn();
  });

  function getHook(rows = 1, cols = 1) {
    gridRows = rows;
    gridColumns = cols;
    return renderHook(() =>
      usePanelManagement(
        gridRows,
        gridColumns,
        setGridRows as unknown as React.Dispatch<React.SetStateAction<number>>,
        setGridColumns as unknown as React.Dispatch<React.SetStateAction<number>>,
        setPanels as unknown as React.Dispatch<React.SetStateAction<any[][]>>,
        setFocusedPanelId as unknown as React.Dispatch<React.SetStateAction<string>>,
        onSplitChange as unknown as (enabled: boolean) => void
      )
    );
  }

  describe('handlePanelFocus', () => {
    it('calls setFocusedPanelId with the panel id', () => {
      const { result } = getHook();
      act(() => {
        result.current.handlePanelFocus('panel-1');
      });
      expect(setFocusedPanelId).toHaveBeenCalledWith('panel-1');
    });
  });

  describe('handleProjectSelect', () => {
    it('updates the matching panel project and clears session when different project', () => {
      const { result } = getHook();
      const panels: Panel[][] = [
        [makePanel('p1', { name: 'ProjectA', path: '/a' }, { id: 's1', projectPath: '/a' })],
      ];

      act(() => {
        result.current.handleProjectSelect('p1', {
          name: 'ProjectB',
          path: '/b',
        } as unknown as Parameters<typeof result.current.handleProjectSelect>[1]);
      });

      expect(setPanels).toHaveBeenCalled();
      const updateFn = setPanels.mock.calls[0][0];
      const updated = updateFn(panels);
      expect(updated[0][0].project?.name).toBe('ProjectB');
      expect(updated[0][0].session).toBeNull();
    });

    it('preserves session when selecting the same project', () => {
      const { result } = getHook();
      const session = { id: 's1', projectPath: '/a' };
      const panels: Panel[][] = [[makePanel('p1', { name: 'ProjectA', path: '/a' }, session)]];

      act(() => {
        result.current.handleProjectSelect('p1', {
          name: 'ProjectA',
          path: '/a',
        } as unknown as Parameters<typeof result.current.handleProjectSelect>[1]);
      });

      const updateFn = setPanels.mock.calls[0][0];
      const updated = updateFn(panels);
      expect(updated[0][0].session).toEqual(session);
    });

    it('does not affect other panels', () => {
      const { result } = getHook();
      const panels: Panel[][] = [
        [
          makePanel('p1', { name: 'ProjectA', path: '/a' }, null),
          makePanel('p2', { name: 'ProjectB', path: '/b' }, null),
        ],
      ];

      act(() => {
        result.current.handleProjectSelect('p1', {
          name: 'ProjectC',
          path: '/c',
        } as unknown as Parameters<typeof result.current.handleProjectSelect>[1]);
      });

      const updateFn = setPanels.mock.calls[0][0];
      const updated = updateFn(panels);
      expect(updated[0][1].project?.name).toBe('ProjectB');
    });

    it('accepts null project', () => {
      const { result } = getHook();
      const panels: Panel[][] = [
        [makePanel('p1', { name: 'ProjectA', path: '/a' }, { id: 's1', projectPath: '/a' })],
      ];

      act(() => {
        result.current.handleProjectSelect('p1', null);
      });

      const updateFn = setPanels.mock.calls[0][0];
      const updated = updateFn(panels);
      expect(updated[0][0].project).toBeNull();
      expect(updated[0][0].session).toBeNull();
    });
  });

  describe('handleSessionSelect', () => {
    it('updates session for matching panel', () => {
      const { result } = getHook();
      const newSession = { id: 's2', projectPath: '/a' };
      const panels: Panel[][] = [[makePanel('p1', null, null)]];

      act(() => {
        result.current.handleSessionSelect(
          'p1',
          newSession as unknown as Parameters<typeof result.current.handleSessionSelect>[1]
        );
      });

      const updateFn = setPanels.mock.calls[0][0];
      const updated = updateFn(panels);
      expect(updated[0][0].session).toEqual(newSession);
    });

    it('does not modify other panels', () => {
      const { result } = getHook();
      const panels: Panel[][] = [[makePanel('p1', null, null), makePanel('p2', null, null)]];

      act(() => {
        result.current.handleSessionSelect('p1', {
          id: 's1',
          projectPath: '/a',
        } as unknown as Parameters<typeof result.current.handleSessionSelect>[1]);
      });

      const updateFn = setPanels.mock.calls[0][0];
      const updated = updateFn(panels);
      expect(updated[0][1].session).toBeNull();
    });
  });

  describe('handleNewSession', () => {
    it('clears session for the panel', () => {
      const { result } = getHook();
      const panels: Panel[][] = [[makePanel('p1', null, { id: 's1', projectPath: '/a' })]];

      act(() => {
        result.current.handleNewSession('p1');
      });

      const updateFn = setPanels.mock.calls[0][0];
      const updated = updateFn(panels);
      expect(updated[0][0].session).toBeNull();
    });
  });

  describe('handleAddColumn', () => {
    it('increments columns when below max', () => {
      const { result } = getHook(1, 1);
      act(() => {
        result.current.handleAddColumn();
      });
      expect(setGridColumns).toHaveBeenCalled();
      const updateFn = setGridColumns.mock.calls[0][0];
      expect(typeof updateFn).toBe('function');
      expect(updateFn(1)).toBe(2);
    });

    it('does not increment when at max (4)', () => {
      const { result } = getHook(1, 4);
      act(() => {
        result.current.handleAddColumn();
      });
      expect(setGridColumns).not.toHaveBeenCalled();
    });

    it('calls onSplitChange(true)', () => {
      const { result } = getHook(1, 2);
      act(() => {
        result.current.handleAddColumn();
      });
      expect(onSplitChange).toHaveBeenCalledWith(true);
    });
  });

  describe('handleRemoveColumn', () => {
    it('decrements columns when above min', () => {
      const { result } = getHook(1, 2);
      act(() => {
        result.current.handleRemoveColumn();
      });
      expect(setGridColumns).toHaveBeenCalled();
    });

    it('does not decrement when at min (1)', () => {
      const { result } = getHook(1, 1);
      act(() => {
        result.current.handleRemoveColumn();
      });
      expect(setGridColumns).not.toHaveBeenCalled();
    });

    it('calls onSplitChange(false) when going from 2 cols to 1 and rows is 1', () => {
      const { result } = getHook(1, 2);
      act(() => {
        result.current.handleRemoveColumn();
      });
      expect(onSplitChange).toHaveBeenCalledWith(false);
    });

    it('does not call onSplitChange(false) when rows > 1', () => {
      const { result } = getHook(2, 2);
      act(() => {
        result.current.handleRemoveColumn();
      });
      expect(onSplitChange).not.toHaveBeenCalledWith(false);
    });
  });

  describe('handleAddRow', () => {
    it('increments rows when below max', () => {
      const { result } = getHook(1, 1);
      act(() => {
        result.current.handleAddRow();
      });
      expect(setGridRows).toHaveBeenCalled();
    });

    it('does not increment when at max (4)', () => {
      const { result } = getHook(4, 1);
      act(() => {
        result.current.handleAddRow();
      });
      expect(setGridRows).not.toHaveBeenCalled();
    });

    it('calls onSplitChange(true)', () => {
      const { result } = getHook(2, 1);
      act(() => {
        result.current.handleAddRow();
      });
      expect(onSplitChange).toHaveBeenCalledWith(true);
    });
  });

  describe('handleRemoveRow', () => {
    it('decrements rows when above min', () => {
      const { result } = getHook(2, 1);
      act(() => {
        result.current.handleRemoveRow();
      });
      expect(setGridRows).toHaveBeenCalled();
    });

    it('does not decrement when at min (1)', () => {
      const { result } = getHook(1, 1);
      act(() => {
        result.current.handleRemoveRow();
      });
      expect(setGridRows).not.toHaveBeenCalled();
    });

    it('calls onSplitChange(false) when going from 2 rows to 1 and cols is 1', () => {
      const { result } = getHook(2, 1);
      act(() => {
        result.current.handleRemoveRow();
      });
      expect(onSplitChange).toHaveBeenCalledWith(false);
    });

    it('does not call onSplitChange(false) when cols > 1', () => {
      const { result } = getHook(2, 2);
      act(() => {
        result.current.handleRemoveRow();
      });
      expect(onSplitChange).not.toHaveBeenCalledWith(false);
    });
  });

  describe('handleRemovePanel', () => {
    it('clears project and session for matching panel', () => {
      const { result } = getHook();
      const panels: Panel[][] = [
        [makePanel('p1', { name: 'Proj', path: '/p' }, { id: 's1', projectPath: '/p' })],
      ];

      act(() => {
        result.current.handleRemovePanel('p1');
      });

      const updateFn = setPanels.mock.calls[0][0];
      const updated = updateFn(panels);
      expect(updated[0][0].project).toBeNull();
      expect(updated[0][0].session).toBeNull();
    });

    it('does not clear other panels', () => {
      const { result } = getHook();
      const panels: Panel[][] = [
        [
          makePanel('p1', { name: 'P1', path: '/1' }, null),
          makePanel('p2', { name: 'P2', path: '/2' }, null),
        ],
      ];

      act(() => {
        result.current.handleRemovePanel('p1');
      });

      const updateFn = setPanels.mock.calls[0][0];
      const updated = updateFn(panels);
      expect(updated[0][1].project?.name).toBe('P2');
    });
  });

  describe('without onSplitChange', () => {
    it('works without onSplitChange callback', () => {
      const { result } = renderHook(() =>
        usePanelManagement(
          1,
          2,
          setGridRows as unknown as React.Dispatch<React.SetStateAction<number>>,
          setGridColumns as unknown as React.Dispatch<React.SetStateAction<number>>,
          setPanels as unknown as React.Dispatch<React.SetStateAction<any[][]>>,
          setFocusedPanelId as unknown as React.Dispatch<React.SetStateAction<string>>
          // no onSplitChange
        )
      );

      expect(() => {
        act(() => {
          result.current.handleAddColumn();
        });
      }).not.toThrow();
    });
  });
});
