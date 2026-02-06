import { useState, useEffect } from 'react';
import { api } from '../utils/api';

/**
 * Hook for managing PRD conflict detection and resolution
 * Handles fetching existing PRDs and detecting potential conflicts
 */
export function usePRDConflictDetector(project) {
  const [existingPRDs, setExistingPRDs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Fetch existing PRDs for conflict detection
  useEffect(() => {
    const fetchExistingPRDs = async () => {
      if (!project?.name) {
        console.log('No project name available:', project);
        return;
      }

      try {
        setLoading(true);
        setError(null);
        console.log('Fetching PRDs for project:', project.name);

        const response = await api.get(`/taskmaster/prd/${encodeURIComponent(project.name)}`);

        if (response.ok) {
          const data = await response.json();
          console.log('Fetched existing PRDs:', data.prds);
          setExistingPRDs(data.prds || []);
        } else {
          console.log('Failed to fetch PRDs:', response.status, response.statusText);
          setError(`Failed to fetch PRDs: ${response.status} ${response.statusText}`);
        }
      } catch (error) {
        console.error('Error fetching existing PRDs:', error);
        setError(error.message);
      } finally {
        setLoading(false);
      }
    };

    fetchExistingPRDs();
  }, [project?.name]);

  /**
   * Check if a filename would conflict with existing PRDs
   * @param {string} fileName - Filename to check
   * @returns {boolean} True if conflict exists
   */
  const hasConflict = (fileName) => {
    if (!fileName || !existingPRDs.length) return false;

    return existingPRDs.some(prd =>
      prd.name && prd.name.toLowerCase() === fileName.toLowerCase()
    );
  };

  /**
   * Get suggestions for resolving filename conflicts
   * @param {string} fileName - Original filename
   * @returns {string[]} Array of suggested filenames
   */
  const getConflictSuggestions = (fileName) => {
    if (!hasConflict(fileName)) return [];

    const suggestions = [];
    const base = fileName.replace(/[-_]\d+$/, ''); // Remove existing number suffix

    for (let i = 1; i <= 5; i++) {
      const suggestion = `${base}-${i}`;
      if (!hasConflict(suggestion)) {
        suggestions.push(suggestion);
      }
    }

    return suggestions;
  };

  /**
   * Refresh the list of existing PRDs
   */
  const refreshPRDs = async () => {
    if (!project?.name) return;

    try {
      setLoading(true);
      setError(null);

      const response = await api.get(`/taskmaster/prd/${encodeURIComponent(project.name)}`);

      if (response.ok) {
        const data = await response.json();
        setExistingPRDs(data.prds || []);
      } else {
        setError(`Failed to refresh PRDs: ${response.status} ${response.statusText}`);
      }
    } catch (error) {
      console.error('Error refreshing PRDs:', error);
      setError(error.message);
    } finally {
      setLoading(false);
    }
  };

  return {
    existingPRDs,
    setExistingPRDs,
    loading,
    error,
    hasConflict,
    getConflictSuggestions,
    refreshPRDs
  };
}