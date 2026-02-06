import { useEffect } from 'react';

/**
 * Hook for managing global keyboard shortcuts
 * Currently handles the global search shortcut (Cmd/Ctrl+K)
 */
export function useGlobalKeyboardShortcuts({ setShowGlobalSearch }) {
  useEffect(() => {
    const handleKeyDown = (e) => {
      // Check for Cmd+K on Mac or Ctrl+K on Windows/Linux
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setShowGlobalSearch(prev => !prev);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [setShowGlobalSearch]);
}