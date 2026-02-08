import { useState, useRef, useEffect } from 'react';


interface UseSplitViewStateReturn {
  id: any;
}

const SPLIT_VIEW_STORAGE_KEY = 'split-view-state';

/**
 * Custom hook for managing split view state including grid dimensions and panel data
 */
export function useSplitViewState(
  selectedProject,
  selectedSession,
  projects,
  isSplitEnabled
): UseSplitViewStateReturn {
  // Load saved state from localStorage
  const loadSavedState = () => {
    try {
      const saved = localStorage.getItem(SPLIT_VIEW_STORAGE_KEY);
      if (saved) {
        return JSON.parse(saved);
      }
    } catch (e) {
      console.warn('Failed to load split view state:', e);
    }
    return null;
  };

  // Save state to localStorage
  const saveState = (rows, cols, panelData, focusedId) => {
    try {
      // Only save project name and session id (not full objects)
      const serializedPanels = panelData.map(row =>
        row.map(p => ({
          id: p.id,
          projectName: p.project?.name || null,
          sessionId: p.session?.id || null
        }))
      );
      localStorage.setItem(SPLIT_VIEW_STORAGE_KEY, JSON.stringify({
        gridRows: rows,
        gridColumns: cols,
        panels: serializedPanels,
        focusedPanelId: focusedId
      }));
    } catch (e) {
      console.warn('Failed to save split view state:', e);
    }
  };

  // Initialize state from localStorage or defaults
  const savedState = loadSavedState();

  // Grid dimensions
  const [gridRows, setGridRows] = useState<any>(() => savedState?.gridRows || 1);
  const [gridColumns, setGridColumns] = useState<any>(() => savedState?.gridColumns || 1);

  // Panel state: 2D array [row][col] of { id, project, session }
  const [panels, setPanels] = useState<any>(() => {
    if (savedState?.panels && projects.length > 0) {
      // Restore panels with full project/session objects
      return savedState.panels.map((row, r) =>
        row.map((p, c) => {
          const project = p.projectName ? projects.find(proj => proj.name === p.projectName) : null;
          const session = project && p.sessionId
            ? [...(project.sessions || []), ...(project.cursorSessions || []), ...(project.codexSessions || [])]
                .find(s => s.id === p.sessionId)
            : null;
          return {
            id: p.id || `panel-${r}-${c}`,
            project: project || null,
            session: session || null
          };
        })
      );
    }
    return [[{ id: 'panel-0-0', project: selectedProject, session: selectedSession }]];
  });

  // Focused panel tracking: which panel should receive sidebar selections
  const [focusedPanelId, setFocusedPanelId] = useState<any>(() => savedState?.focusedPanelId || 'panel-0-0');

  // Track previous isSplitEnabled to detect when split view is just enabled
  const prevSplitEnabledRef = useRef<any>(isSplitEnabled);

  // Restore panels when projects are loaded (for initial page load)
  const hasRestoredRef = useRef<any>(false);
  useEffect(() => {
    if (hasRestoredRef.current || projects.length === 0) return;

    const saved = loadSavedState();
    if (saved?.panels) {
      hasRestoredRef.current = true;
      setPanels(saved.panels.map((row, r) =>
        row.map((p, c) => {
          const project = p.projectName ? projects.find(proj => proj.name === p.projectName) : null;
          const session = project && p.sessionId
            ? [...(project.sessions || []), ...(project.cursorSessions || []), ...(project.codexSessions || [])]
                .find(s => s.id === p.sessionId)
            : null;
          return {
            id: p.id || `panel-${r}-${c}`,
            project: project || null,
            session: session || null
          };
        })
      ));
    }
  }, [projects]);

  // Save state when grid or panels change
  useEffect(() => {
    if (isSplitEnabled) {
      saveState(gridRows, gridColumns, panels, focusedPanelId);
    }
  }, [gridRows, gridColumns, panels, focusedPanelId, isSplitEnabled]);

  // When split view is just enabled, restore saved state or use current selection
  useEffect(() => {
    const wasDisabled = !prevSplitEnabledRef.current;
    const isNowEnabled = isSplitEnabled;
    prevSplitEnabledRef.current = isSplitEnabled;

    if (wasDisabled && isNowEnabled) {
      const saved = loadSavedState();
      if (saved && saved.gridRows && saved.gridColumns && saved.panels) {
        // Restore saved grid dimensions
        setGridRows(saved.gridRows);
        setGridColumns(saved.gridColumns);
        if (saved.focusedPanelId) {
          setFocusedPanelId(saved.focusedPanelId);
        }
        // Restore panels with project/session objects
        if (projects.length > 0) {
          setPanels(saved.panels.map((row, r) =>
            row.map((p, c) => {
              const project = p.projectName ? projects.find(proj => proj.name === p.projectName) : null;
              const session = project && p.sessionId
                ? [...(project.sessions || []), ...(project.cursorSessions || []), ...(project.codexSessions || [])]
                    .find(s => s.id === p.sessionId)
                : null;
              return {
                id: p.id || `panel-${r}-${c}`,
                project: project || null,
                session: session || null
              };
            })
          ));
        }
      } else {
        // No saved state - use current selection
        setGridRows(1);
        setGridColumns(1);
        setPanels([[{ id: 'panel-0-0', project: selectedProject, session: selectedSession }]]);
      }
    }
  }, [isSplitEnabled, selectedProject, selectedSession, projects]);

  // Sync grid dimensions with panels array
  useEffect(() => {
    setPanels(prev => {
      const newPanels = [];
      for (let r = 0; r < gridRows; r++) {
        const row = [];
        for (let c = 0; c < gridColumns; c++) {
          // Reuse existing panel if available, otherwise create new
          if (prev[r] && prev[r][c]) {
            row.push(prev[r][c]);
          } else {
            row.push({ id: `panel-${r}-${c}-${Date.now()}`, project: null, session: null });
          }
        }
        newPanels.push(row);
      }
      return newPanels;
    });
  }, [gridRows, gridColumns]);

  return {
    gridRows,
    gridColumns,
    panels,
    focusedPanelId,
    setGridRows,
    setGridColumns,
    setPanels,
    setFocusedPanelId
  };
}