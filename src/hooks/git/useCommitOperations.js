import { useState, useEffect } from 'react';

/**
 * Hook for managing commit operations and commit history
 */
export function useCommitOperations(gitOps, loadGitData) {
  const [commitMessage, setCommitMessage] = useState('');
  const [recentCommits, setRecentCommits] = useState([]);
  const [expandedCommits, setExpandedCommits] = useState(new Set());
  const [commitDiffs, setCommitDiffs] = useState({});

  // Provider state for commit message generation
  const [provider, setProvider] = useState(() => {
    return localStorage.getItem('selected-provider') || 'claude';
  });

  // Listen for provider changes in localStorage
  useEffect(() => {
    const handleStorageChange = () => {
      const newProvider = localStorage.getItem('selected-provider') || 'claude';
      setProvider(newProvider);
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  const loadCommitHistory = async () => {
    const commits = await gitOps.fetchRecentCommits(10);
    setRecentCommits(commits);
  };

  const handleCommit = async (selectedFiles) => {
    if (!commitMessage.trim() || selectedFiles.size === 0) return false;

    const success = await gitOps.handleCommit(commitMessage, selectedFiles);
    if (success) {
      // Reset state after successful commit
      setCommitMessage('');
      loadGitData();
      return true;
    }
    return false;
  };

  const handleCreateInitialCommit = async () => {
    const success = await gitOps.createInitialCommit();
    if (success) {
      loadGitData();
      return true;
    }
    return false;
  };

  const handleGenerateCommitMessage = async (selectedFiles) => {
    const message = await gitOps.generateCommitMessage(selectedFiles, provider);
    if (message) {
      setCommitMessage(message);
      return true;
    }
    return false;
  };

  const toggleCommitExpanded = (commitHash) => {
    setExpandedCommits(prev => {
      const newSet = new Set(prev);
      if (newSet.has(commitHash)) {
        newSet.delete(commitHash);
      } else {
        newSet.add(commitHash);
        // Fetch diff for this commit if not already fetched
        if (!commitDiffs[commitHash]) {
          fetchCommitDiff(commitHash);
        }
      }
      return newSet;
    });
  };

  const fetchCommitDiff = async (commitHash) => {
    const diff = await gitOps.fetchCommitDiff(commitHash);
    if (diff) {
      setCommitDiffs(prev => ({
        ...prev,
        [commitHash]: diff
      }));
    }
  };

  return {
    // State
    commitMessage,
    recentCommits,
    expandedCommits,
    commitDiffs,
    provider,

    // Actions
    setCommitMessage,
    loadCommitHistory,
    handleCommit,
    handleCreateInitialCommit,
    handleGenerateCommitMessage,
    toggleCommitExpanded,
    fetchCommitDiff
  };
}