import { useCallback } from 'react';

import type { ProjectViewModel, SessionListItem } from '@shared/models';

/**
 * Panel data structure
 */
interface Panel {
  id: string;
  project: ProjectViewModel | null;
  session: SessionListItem | null;
}

/**
 * Custom hook for panel management operations
 */
export function usePanelManagement(
  gridRows: number,
  gridColumns: number,
  setGridRows: React.Dispatch<React.SetStateAction<number>>,
  setGridColumns: React.Dispatch<React.SetStateAction<number>>,
  setPanels: React.Dispatch<React.SetStateAction<Panel[][]>>,
  setFocusedPanelId: React.Dispatch<React.SetStateAction<string>>,
  onSplitChange?: (enabled: boolean) => void
) {
  // Handle panel focus
  const handlePanelFocus = useCallback(
    (panelId: string) => {
      setFocusedPanelId(panelId);
    },
    [setFocusedPanelId]
  );

  // Handle panel project selection
  const handleProjectSelect = useCallback(
    (panelId: string, project: ProjectViewModel | null) => {
      setPanels((prev) =>
        prev.map((row) =>
          row.map((p) => {
            if (p.id !== panelId) return p;
            // If selecting the same project, preserve the session
            if (p.project?.name === project?.name) {
              return { ...p, project };
            }
            // Different project selected, clear the session
            return { ...p, project, session: null };
          })
        )
      );
    },
    [setPanels]
  );

  // Handle panel session selection
  const handleSessionSelect = useCallback(
    (panelId: string, session: SessionListItem | null) => {
      setPanels((prev) =>
        prev.map((row) => row.map((p) => (p.id === panelId ? { ...p, session } : p)))
      );
    },
    [setPanels]
  );

  // Handle new session for a panel
  const handleNewSession = useCallback(
    (panelId: string) => {
      setPanels((prev) =>
        prev.map((row) => row.map((p) => (p.id === panelId ? { ...p, session: null } : p)))
      );
    },
    [setPanels]
  );

  // Add a column
  const handleAddColumn = useCallback(() => {
    if (gridColumns >= 4) return;
    setGridColumns((prev) => prev + 1);
    onSplitChange?.(true);
  }, [gridColumns, onSplitChange, setGridColumns]);

  // Remove a column
  const handleRemoveColumn = useCallback(() => {
    if (gridColumns <= 1) return;
    setGridColumns((prev) => prev - 1);
    if (gridColumns === 2 && gridRows === 1) {
      onSplitChange?.(false);
    }
  }, [gridColumns, gridRows, onSplitChange, setGridColumns]);

  // Add a row
  const handleAddRow = useCallback(() => {
    if (gridRows >= 4) return;
    setGridRows((prev) => prev + 1);
    onSplitChange?.(true);
  }, [gridRows, onSplitChange, setGridRows]);

  // Remove a row
  const handleRemoveRow = useCallback(() => {
    if (gridRows <= 1) return;
    setGridRows((prev) => prev - 1);
    if (gridRows === 2 && gridColumns === 1) {
      onSplitChange?.(false);
    }
  }, [gridRows, gridColumns, onSplitChange, setGridRows]);

  // Remove a specific panel (converts to smaller grid if possible)
  const handleRemovePanel = useCallback(
    (panelId: string) => {
      // For simplicity, just clear the panel content instead of removing
      setPanels((prev) =>
        prev.map((row) =>
          row.map((p) => (p.id === panelId ? { ...p, project: null, session: null } : p))
        )
      );
    },
    [setPanels]
  );

  return {
    handlePanelFocus,
    handleProjectSelect,
    handleSessionSelect,
    handleNewSession,
    handleAddColumn,
    handleRemoveColumn,
    handleAddRow,
    handleRemoveRow,
    handleRemovePanel,
  };
}
