import { useState, useEffect, useRef } from 'react';

/**
 * Hook for managing Git panel operations - branch selector and commit history
 * Consolidated from useBranchOperations and useCommitOperations
 */
export function useGitPanelOperations(gitOps, loadGitData) {
  // === Branch Operations State ===
  const [showBranchDropdown, setShowBranchDropdown] = useState(false);
  const [showNewBranchModal, setShowNewBranchModal] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');
  const dropdownRef = useRef(null);

  // === Commit Operations State ===
  const [commitMessage, setCommitMessage] = useState('');
  const [recentCommits, setRecentCommits] = useState([]);
  const [expandedCommits, setExpandedCommits] = useState(new Set());
  const [commitDiffs, setCommitDiffs] = useState({});

  // Provider state for commit message generation
  const [provider, setProvider] = useState(() => {
    return localStorage.getItem('selected-provider') || 'claude';
  });

  // Handle click outside dropdown
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowBranchDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Listen for provider changes in localStorage
  useEffect(() => {
    const handleStorageChange = () => {
      const newProvider = localStorage.getItem('selected-provider') || 'claude';
      setProvider(newProvider);
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  // === Branch Operations ===
  const handleSwitchBranch = async (branchName, setCurrentBranch) => {
    const success = await gitOps.switchBranch(branchName);
    if (success) {
      setCurrentBranch(branchName);
      setShowBranchDropdown(false);
      loadGitData(); // Refresh status after branch switch
      return true;
    }
    return false;
  };

  const handleCreateBranch = async (setCurrentBranch) => {
    if (!newBranchName.trim()) return false;

    const success = await gitOps.createBranch(newBranchName.trim());
    if (success) {
      setCurrentBranch(newBranchName.trim());
      setShowNewBranchModal(false);
      setShowBranchDropdown(false);
      setNewBranchName('');
      loadGitData();
      return true;
    }
    return false;
  };

  const openNewBranchModal = () => {
    setShowNewBranchModal(true);
    setShowBranchDropdown(false);
  };

  const closeNewBranchModal = () => {
    setShowNewBranchModal(false);
    setNewBranchName('');
  };

  // === Commit Operations ===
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
    // === Branch State ===
    showBranchDropdown,
    showNewBranchModal,
    newBranchName,
    dropdownRef,

    // === Branch Actions ===
    setShowBranchDropdown,
    setNewBranchName,
    handleSwitchBranch,
    handleCreateBranch,
    openNewBranchModal,
    closeNewBranchModal,

    // === Commit State ===
    commitMessage,
    recentCommits,
    expandedCommits,
    commitDiffs,
    provider,

    // === Commit Actions ===
    setCommitMessage,
    loadCommitHistory,
    handleCommit,
    handleCreateInitialCommit,
    handleGenerateCommitMessage,
    toggleCommitExpanded,
    fetchCommitDiff
  };
}
