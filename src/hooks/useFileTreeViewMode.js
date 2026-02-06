import { useState, useEffect } from 'react';

export function useFileTreeViewMode() {
  const [viewMode, setViewMode] = useState('detailed'); // 'simple', 'detailed', 'compact'

  // Load view mode preference from localStorage
  useEffect(() => {
    const savedViewMode = localStorage.getItem('file-tree-view-mode');
    if (savedViewMode && ['simple', 'detailed', 'compact'].includes(savedViewMode)) {
      setViewMode(savedViewMode);
    }
  }, []);

  // Change view mode and save preference
  const changeViewMode = (mode) => {
    setViewMode(mode);
    localStorage.setItem('file-tree-view-mode', mode);
  };

  return {
    viewMode,
    changeViewMode
  };
}