import { useState, useEffect } from 'react';

/**
 * Hook for managing git status, branch info, and file selection
 */
export function useGitStatus(selectedProject, gitOps, activeView) {
  const [gitStatus, setGitStatus] = useState(null);
  const [gitDiff, setGitDiff] = useState({});
  const [currentBranch, setCurrentBranch] = useState('');
  const [branches, setBranches] = useState([]);
  const [selectedFiles, setSelectedFiles] = useState(new Set());
  const [expandedFiles, setExpandedFiles] = useState(new Set());
  const [remoteStatus, setRemoteStatus] = useState(null);

  // Load data when project changes
  useEffect(() => {
    if (selectedProject) {
      loadGitData();
    }
  }, [selectedProject, activeView]);

  // Centralized data loading function
  const loadGitData = async () => {
    const [status, branchList, remoteInfo] = await Promise.all([
      gitOps.fetchGitStatus(),
      gitOps.fetchBranches(),
      gitOps.fetchRemoteStatus()
    ]);

    if (status) {
      setGitStatus(status);
      if (status.branch) {
        setCurrentBranch(status.branch);
      }

      // Auto-select all changed files
      const allFiles = new Set([
        ...(status.modified || []),
        ...(status.added || []),
        ...(status.deleted || []),
        ...(status.untracked || [])
      ]);
      setSelectedFiles(allFiles);

      // Fetch diffs for changed files
      const filesToFetch = [...allFiles];
      for (const file of filesToFetch) {
        fetchDiffForFile(file);
      }
    }

    setBranches(branchList);
    setRemoteStatus(remoteInfo);
  };

  const fetchDiffForFile = async (filePath) => {
    const diff = await gitOps.fetchFileDiff(filePath);
    if (diff) {
      setGitDiff(prev => ({
        ...prev,
        [filePath]: diff
      }));
    }
  };

  // File selection operations
  const toggleFileSelected = (filePath) => {
    setSelectedFiles(prev => {
      const newSet = new Set(prev);
      if (newSet.has(filePath)) {
        newSet.delete(filePath);
      } else {
        newSet.add(filePath);
      }
      return newSet;
    });
  };

  const selectAllFiles = () => {
    if (!gitStatus) return;
    const allFiles = new Set([
      ...(gitStatus?.modified || []),
      ...(gitStatus?.added || []),
      ...(gitStatus?.deleted || []),
      ...(gitStatus?.untracked || [])
    ]);
    setSelectedFiles(allFiles);
  };

  const deselectAllFiles = () => {
    setSelectedFiles(new Set());
  };

  // File expansion operations
  const toggleFileExpanded = (filePath) => {
    setExpandedFiles(prev => {
      const newSet = new Set(prev);
      if (newSet.has(filePath)) {
        newSet.delete(filePath);
      } else {
        newSet.add(filePath);
      }
      return newSet;
    });
  };

  // File operations handlers that update local state
  const handleFileOperationSuccess = (filePath) => {
    // Remove from selected files and refresh status
    setSelectedFiles(prev => {
      const newSet = new Set(prev);
      newSet.delete(filePath);
      return newSet;
    });
    loadGitData();
  };

  return {
    // State
    gitStatus,
    gitDiff,
    currentBranch,
    branches,
    selectedFiles,
    expandedFiles,
    remoteStatus,

    // Actions
    loadGitData,
    fetchDiffForFile,
    toggleFileSelected,
    selectAllFiles,
    deselectAllFiles,
    toggleFileExpanded,
    handleFileOperationSuccess,

    // Setters (for cases where direct state updates are needed)
    setCurrentBranch,
    setSelectedFiles,
    setGitStatus
  };
}