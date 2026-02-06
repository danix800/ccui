import { useState, useCallback } from 'react';
import { authenticatedFetch } from '../../utils/api';

/**
 * Custom hook for Git information and status operations
 * Handles git status, commits history, and diff operations
 */
export const useGitInfo = (selectedProject) => {
  const [isLoading, setIsLoading] = useState(false);

  // Fetch git status
  const fetchGitStatus = useCallback(async () => {
    if (!selectedProject) return null;

    setIsLoading(true);
    try {
      const response = await authenticatedFetch(`/api/git/status?project=${encodeURIComponent(selectedProject.name)}`);
      const data = await response.json();

      if (data.error) {
        console.error('Git status error:', data.error);
        return { error: data.error, details: data.details };
      } else {
        return data;
      }
    } catch (error) {
      console.error('Error fetching git status:', error);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [selectedProject]);

  // Fetch recent commits
  const fetchRecentCommits = useCallback(async (limit = 10) => {
    if (!selectedProject) return [];

    try {
      const response = await authenticatedFetch(`/api/git/commits?project=${encodeURIComponent(selectedProject.name)}&limit=${limit}`);
      const data = await response.json();

      return !data.error && data.commits ? data.commits : [];
    } catch (error) {
      console.error('Error fetching commits:', error);
      return [];
    }
  }, [selectedProject]);

  // Fetch file diff
  const fetchFileDiff = useCallback(async (filePath) => {
    if (!selectedProject || !filePath) return null;

    try {
      const response = await authenticatedFetch(`/api/git/diff?project=${encodeURIComponent(selectedProject.name)}&file=${encodeURIComponent(filePath)}`);
      const data = await response.json();

      if (!data.error && data.diff) {
        return data.diff;
      }
      return null;
    } catch (error) {
      console.error('Error fetching file diff:', error);
      return null;
    }
  }, [selectedProject]);

  // Fetch commit diff
  const fetchCommitDiff = useCallback(async (commitHash) => {
    if (!selectedProject || !commitHash) return null;

    try {
      const response = await authenticatedFetch(`/api/git/commit-diff?project=${encodeURIComponent(selectedProject.name)}&commit=${commitHash}`);
      const data = await response.json();

      return !data.error && data.diff ? data.diff : null;
    } catch (error) {
      console.error('Error fetching commit diff:', error);
      return null;
    }
  }, [selectedProject]);

  // Handle file open with diff
  const handleFileOpen = useCallback(async (filePath, onFileOpen) => {
    if (!onFileOpen || !selectedProject || !filePath) return;

    try {
      // Fetch file content with diff information
      const response = await authenticatedFetch(`/api/git/file-with-diff?project=${encodeURIComponent(selectedProject.name)}&file=${encodeURIComponent(filePath)}`);
      const data = await response.json();

      if (data.error) {
        console.error('Error fetching file with diff:', data.error);
        // Fallback: open without diff info
        onFileOpen(filePath);
        return;
      }

      // Create diffInfo object for CodeEditor
      const diffInfo = {
        old_string: data.oldContent || '',
        new_string: data.currentContent || ''
      };

      // Open file with diff information
      onFileOpen(filePath, diffInfo);
    } catch (error) {
      console.error('Error opening file:', error);
      // Fallback: open without diff info
      onFileOpen(filePath);
    }
  }, [selectedProject]);

  return {
    // State
    isLoading,
    // Operations
    fetchGitStatus,
    fetchRecentCommits,
    fetchFileDiff,
    fetchCommitDiff,
    handleFileOpen
  };
};

export default useGitInfo;