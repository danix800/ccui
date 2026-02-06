import { useState, useEffect, useRef, useCallback } from 'react';

/**
 * Custom hook for managing loading progress state with automatic cleanup
 * Handles progress updates and automatically clears progress after completion
 */
export const useLoadingProgress = () => {
  const [loadingProgress, setLoadingProgress] = useState(null); // { phase, current, total, currentProject }

  // Ref to track loading progress timeout for cleanup
  const loadingProgressTimeoutRef = useRef(null);

  /**
   * Set loading progress with automatic timeout cleanup for completed states
   * @param {object|null} progress - Progress object with phase, current, total, currentProject
   */
  const setLoadingProgressWithTimeout = useCallback((progress) => {
    if (loadingProgressTimeoutRef.current) {
      clearTimeout(loadingProgressTimeoutRef.current);
      loadingProgressTimeoutRef.current = null;
    }

    setLoadingProgress(progress);

    if (progress?.phase === 'complete') {
      loadingProgressTimeoutRef.current = setTimeout(() => {
        setLoadingProgress(null);
        loadingProgressTimeoutRef.current = null;
      }, 500);
    }
  }, []);

  /**
   * Clear loading progress immediately
   */
  const clearLoadingProgress = useCallback(() => {
    if (loadingProgressTimeoutRef.current) {
      clearTimeout(loadingProgressTimeoutRef.current);
      loadingProgressTimeoutRef.current = null;
    }
    setLoadingProgress(null);
  }, []);

  /**
   * Check if currently loading
   * @returns {boolean} True if loading is in progress
   */
  const isLoading = loadingProgress && loadingProgress.phase !== 'complete';

  // Cleanup loading progress timeout on unmount
  useEffect(() => {
    return () => {
      if (loadingProgressTimeoutRef.current) {
        clearTimeout(loadingProgressTimeoutRef.current);
        loadingProgressTimeoutRef.current = null;
      }
    };
  }, []);

  return {
    loadingProgress,
    setLoadingProgressWithTimeout,
    clearLoadingProgress,
    isLoading
  };
};