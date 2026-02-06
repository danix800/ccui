import { useState, useCallback } from 'react';
import { authenticatedFetch } from '../../utils/api';

/**
 * Custom hook for Git commit operations
 * Handles commit, initial commit, and commit message generation
 */
export const useGitCommit = (selectedProject) => {
  const [isCommitting, setIsCommitting] = useState(false);
  const [isCreatingInitialCommit, setIsCreatingInitialCommit] = useState(false);
  const [isGeneratingMessage, setIsGeneratingMessage] = useState(false);

  // Handle commit
  const handleCommit = useCallback(async (commitMessage, selectedFiles) => {
    if (!selectedProject || !commitMessage.trim() || selectedFiles.size === 0) return false;

    setIsCommitting(true);
    try {
      const response = await authenticatedFetch('/api/git/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name,
          message: commitMessage,
          files: Array.from(selectedFiles)
        })
      });

      const data = await response.json();
      if (data.success) {
        return true;
      } else {
        console.error('Commit failed:', data.error);
        return false;
      }
    } catch (error) {
      console.error('Error committing changes:', error);
      return false;
    } finally {
      setIsCommitting(false);
    }
  }, [selectedProject]);

  // Create initial commit
  const createInitialCommit = useCallback(async () => {
    if (!selectedProject) return false;

    setIsCreatingInitialCommit(true);
    try {
      const response = await authenticatedFetch('/api/git/initial-commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name
        })
      });

      const data = await response.json();
      if (data.success) {
        return true;
      } else {
        console.error('Initial commit failed:', data.error);
        alert(data.error || 'Failed to create initial commit');
        return false;
      }
    } catch (error) {
      console.error('Error creating initial commit:', error);
      alert('Failed to create initial commit');
      return false;
    } finally {
      setIsCreatingInitialCommit(false);
    }
  }, [selectedProject]);

  // Generate commit message
  const generateCommitMessage = useCallback(async (selectedFiles, provider) => {
    if (!selectedProject || selectedFiles.size === 0) return null;

    setIsGeneratingMessage(true);
    try {
      const response = await authenticatedFetch('/api/git/generate-commit-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name,
          files: Array.from(selectedFiles),
          provider: provider
        })
      });

      const data = await response.json();
      if (data.message) {
        return data.message;
      } else {
        console.error('Failed to generate commit message:', data.error);
        return null;
      }
    } catch (error) {
      console.error('Error generating commit message:', error);
      return null;
    } finally {
      setIsGeneratingMessage(false);
    }
  }, [selectedProject]);

  return {
    // State
    isCommitting,
    isCreatingInitialCommit,
    isGeneratingMessage,
    // Operations
    handleCommit,
    createInitialCommit,
    generateCommitMessage
  };
};

export default useGitCommit;