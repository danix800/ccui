import { useState, useCallback } from 'react';
import { authenticatedFetch } from '../../../utils/api';

/**
 * Custom hook for Git operations
 * Consolidated from useGitInfo, useGitBranch, useGitCommit, useGitRemote, and useGitFile
 */
export const useGitOperations = (selectedProject) => {
  // === Info State ===
  const [isLoading, setIsLoading] = useState(false);

  // === Branch State ===
  const [isCreatingBranch, setIsCreatingBranch] = useState(false);

  // === Commit State ===
  const [isCommitting, setIsCommitting] = useState(false);
  const [isCreatingInitialCommit, setIsCreatingInitialCommit] = useState(false);
  const [isGeneratingMessage, setIsGeneratingMessage] = useState(false);

  // === Remote State ===
  const [isFetching, setIsFetching] = useState(false);
  const [isPulling, setIsPulling] = useState(false);
  const [isPushing, setIsPushing] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);

  // === Info Operations ===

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

  // === Branch Operations ===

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

  // === Commit Operations ===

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

  // === Remote Operations ===

  // Fetch remote status
  const fetchRemoteStatus = useCallback(async () => {
    if (!selectedProject) return null;

    try {
      const response = await authenticatedFetch(`/api/git/remote-status?project=${encodeURIComponent(selectedProject.name)}`);
      const data = await response.json();

      return !data.error ? data : null;
    } catch (error) {
      console.error('Error fetching remote status:', error);
      return null;
    }
  }, [selectedProject]);

  // Handle fetch
  const handleFetch = useCallback(async () => {
    if (!selectedProject) return false;

    setIsFetching(true);
    try {
      const response = await authenticatedFetch('/api/git/fetch', {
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
        console.error('Fetch failed:', data.error);
        return false;
      }
    } catch (error) {
      console.error('Error fetching from remote:', error);
      return false;
    } finally {
      setIsFetching(false);
    }
  }, [selectedProject]);

  // Handle pull
  const handlePull = useCallback(async () => {
    if (!selectedProject) return false;

    setIsPulling(true);
    try {
      const response = await authenticatedFetch('/api/git/pull', {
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
        console.error('Pull failed:', data.error);
        return false;
      }
    } catch (error) {
      console.error('Error pulling from remote:', error);
      return false;
    } finally {
      setIsPulling(false);
    }
  }, [selectedProject]);

  // Handle push
  const handlePush = useCallback(async () => {
    if (!selectedProject) return false;

    setIsPushing(true);
    try {
      const response = await authenticatedFetch('/api/git/push', {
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
        console.error('Push failed:', data.error);
        return false;
      }
    } catch (error) {
      console.error('Error pushing to remote:', error);
      return false;
    } finally {
      setIsPushing(false);
    }
  }, [selectedProject]);

  // Handle publish
  const handlePublish = useCallback(async (currentBranch) => {
    if (!selectedProject || !currentBranch) return false;

    setIsPublishing(true);
    try {
      const response = await authenticatedFetch('/api/git/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name,
          branch: currentBranch
        })
      });

      const data = await response.json();
      if (data.success) {
        return true;
      } else {
        console.error('Publish failed:', data.error);
        return false;
      }
    } catch (error) {
      console.error('Error publishing branch:', error);
      return false;
    } finally {
      setIsPublishing(false);
    }
  }, [selectedProject]);

  // === File Operations ===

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
    // State from all operations
    isLoading,
    isFetching,
    isPulling,
    isPushing,
    isPublishing,
    isCommitting,
    isCreatingBranch,
    isCreatingInitialCommit,
    isGeneratingMessage,

    // Info operations
    fetchGitStatus,
    fetchRecentCommits,
    fetchFileDiff,
    fetchCommitDiff,
    handleFileOpen,

    // Branch operations
    fetchBranches,
    switchBranch,
    createBranch,

    // Remote operations
    fetchRemoteStatus,
    handleFetch,
    handlePull,
    handlePush,
    handlePublish,

    // Commit operations
    handleCommit,
    createInitialCommit,
    generateCommitMessage,

    // File operations
    discardChanges,
    deleteUntrackedFile
  };
};

export default useGitOperations;
