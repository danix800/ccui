import { useEffect } from 'react';

/**
 * Custom hook for handling external project/session selections from sidebar
 * When split mode is enabled and user clicks in sidebar, apply to focused panel
 */
export function useProjectSessionSync(
  isSplitEnabled,
  externalProjectSelect,
  externalSessionSelect,
  focusedPanelId,
  panels,
  setPanels,
  projects,
  onExternalSelectHandled
) {
  // Handle external project selections from sidebar
  useEffect(() => {
    if (!isSplitEnabled) return;

    if (externalProjectSelect) {
      // Apply project selection to the focused panel
      setPanels(prev => prev.map(row =>
        row.map(p => {
          if (p.id !== focusedPanelId) return p;
          // If selecting the same project, preserve the session
          if (p.project?.name === externalProjectSelect?.name) {
            return { ...p, project: externalProjectSelect };
          }
          // Different project selected, clear the session
          return { ...p, project: externalProjectSelect, session: null };
        })
      ));
      // Defer clearing to avoid state update during render
      setTimeout(() => onExternalSelectHandled?.(), 0);
    }
  }, [externalProjectSelect, focusedPanelId, isSplitEnabled, onExternalSelectHandled, setPanels]);

  useEffect(() => {
    if (!isSplitEnabled) return;

    if (externalSessionSelect) {
      // Apply session selection to the focused panel
      // Also update the project based on the session's __projectName
      const sessionProjectName = externalSessionSelect.__projectName;
      const sessionProject = sessionProjectName
        ? projects.find(p => p.name === sessionProjectName)
        : null;

      setPanels(prev => prev.map(row =>
        row.map(p => p.id === focusedPanelId
          ? { ...p, session: externalSessionSelect, project: sessionProject || p.project }
          : p)
      ));
      // Defer clearing to avoid state update during render
      setTimeout(() => onExternalSelectHandled?.(), 0);
    }
  }, [externalSessionSelect, focusedPanelId, isSplitEnabled, onExternalSelectHandled, projects, setPanels]);
}