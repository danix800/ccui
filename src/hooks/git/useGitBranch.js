import { useState, useCallback } from 'react';
import { authenticatedFetch } from '../../utils/api';

/**
 * Custom hook for Git branch operations
 * Handles branch fetching, creation, and switching
 */
export const useGitBranch = (selectedProject) => {
  const [isCreatingBranch, setIsCreatingBranch] = useState(false);

  // Fetch branches
  const fetchBranches = useCallback(async () => {
    if (!selectedProject) return [];

    try {
      const response = await authenticatedFetch(`/api/git/branches?project=${encodeURIComponent(selectedProject.name)}`);
      const data = await response.json();

      return !data.error && data.branches ? data.branches : [];
    } catch (error) {
      console.error('Error fetching branches:', error);
      return [];
    }
  }, [selectedProject]);

  // Switch branch
  const switchBranch = useCallback(async (branchName) => {
    if (!selectedProject) return false;

    try {
      const response = await authenticatedFetch('/api/git/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name,
          branch: branchName
        })
      });

      const data = await response.json();
      if (data.success) {
        return true;
      } else {
        console.error('Failed to switch branch:', data.error);
        return false;
      }
    } catch (error) {
      console.error('Error switching branch:', error);
      return false;
    }
  }, [selectedProject]);

  // Create branch
  const createBranch = useCallback(async (branchName) => {
    if (!selectedProject || !branchName.trim()) return false;

    setIsCreatingBranch(true);
    try {
      const response = await authenticatedFetch('/api/git/create-branch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name,
          branch: branchName.trim()
        })
      });

      const data = await response.json();
      if (data.success) {
        return true;
      } else {
        console.error('Failed to create branch:', data.error);
        return false;
      }
    } catch (error) {
      console.error('Error creating branch:', error);
      return false;
    } finally {
      setIsCreatingBranch(false);
    }
  }, [selectedProject]);

  return {
    // State
    isCreatingBranch,
    // Operations
    fetchBranches,
    switchBranch,
    createBranch
  };
};

export default useGitBranch;