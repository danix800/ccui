import { useCallback } from 'react';
import { authenticatedFetch } from '../../utils/api';

/**
 * Custom hook for Git file operations
 * Handles discarding changes and deleting untracked files
 */
export const useGitFile = (selectedProject) => {
  // Discard changes
  const discardChanges = useCallback(async (filePath) => {
    if (!selectedProject || !filePath) return false;

    try {
      const response = await authenticatedFetch('/api/git/discard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name,
          file: filePath
        })
      });

      const data = await response.json();
      if (data.success) {
        return true;
      } else {
        console.error('Discard failed:', data.error);
        return false;
      }
    } catch (error) {
      console.error('Error discarding changes:', error);
      return false;
    }
  }, [selectedProject]);

  // Delete untracked file
  const deleteUntrackedFile = useCallback(async (filePath) => {
    if (!selectedProject || !filePath) return false;

    try {
      const response = await authenticatedFetch('/api/git/delete-untracked', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name,
          file: filePath
        })
      });

      const data = await response.json();
      if (data.success) {
        return true;
      } else {
        console.error('Delete failed:', data.error);
        return false;
      }
    } catch (error) {
      console.error('Error deleting untracked file:', error);
      return false;
    }
  }, [selectedProject]);

  return {
    // Operations
    discardChanges,
    deleteUntrackedFile
  };
};

export default useGitFile;