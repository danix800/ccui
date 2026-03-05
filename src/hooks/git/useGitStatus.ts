import { useState, useEffect, useCallback } from 'react';

import type { ProjectViewModel } from '@shared/models';
import type { Dispatch, SetStateAction } from 'react';

interface GitStatus {
  branch?: string;
  modified?: string[];
  added?: string[];
  deleted?: string[];
  untracked?: string[];
  staged?: string[];
  ahead?: number;
  behind?: number;
  error?: string;
  details?: string;
}

interface GitDiff {
  [filePath: string]: string;
}

interface RemoteStatus {
  ahead?: number;
  behind?: number;
  upToDate?: boolean;
}

interface Branch {
  name: string;
  current: boolean;
  remote?: string;
}

interface GitOperations {
  fetchGitStatus: () => Promise<GitStatus | null>;
  fetchBranches: () => Promise<Branch[]>;
  fetchRemoteStatus: () => Promise<RemoteStatus | null>;
  fetchFileDiff: (filePath: string) => Promise<string | null>;
}

interface UseGitStatusReturn {
  // State
  gitStatus: GitStatus | null;
  gitDiff: GitDiff;
  currentBranch: string;
  branches: string[];
  selectedFiles: Set<string>;
  expandedFiles: Set<string>;
  remoteStatus: RemoteStatus | null;

  // Actions
  loadGitData: () => Promise<void>;
  fetchDiffForFile: (filePath: string) => Promise<void>;
  toggleFileSelected: (filePath: string) => void;
  selectAllFiles: () => void;
  deselectAllFiles: () => void;
  toggleFileExpanded: (filePath: string) => void;
  handleFileOperationSuccess: (filePath: string) => void;

  // Setters
  setCurrentBranch: Dispatch<SetStateAction<string>>;
  setSelectedFiles: Dispatch<SetStateAction<Set<string>>>;
  setGitStatus: Dispatch<SetStateAction<GitStatus | null>>;
}

/**
 * Hook for managing git status, branch info, and file selection
 */
export function useGitStatus(
  selectedProject: ProjectViewModel | null,
  gitOps: GitOperations,
  activeView: string
): UseGitStatusReturn {
  const [gitStatus, setGitStatus] = useState<GitStatus | null>(null);
  const [gitDiff, setGitDiff] = useState<GitDiff>({});
  const [currentBranch, setCurrentBranch] = useState<string>('');
  const [branches, setBranches] = useState<string[]>([]);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [expandedFiles, setExpandedFiles] = useState<Set<string>>(new Set());
  const [remoteStatus, setRemoteStatus] = useState<RemoteStatus | null>(null);

  const fetchDiffForFile = useCallback(
    async (filePath: string): Promise<void> => {
      const diff = await gitOps.fetchFileDiff(filePath);
      if (diff) {
        setGitDiff((prev) => ({
          ...prev,
          [filePath]: diff,
        }));
      }
    },
    [gitOps]
  );

  // Centralized data loading function
  const loadGitData = useCallback(async (): Promise<void> => {
    const [status, branchList, remoteInfo] = await Promise.all([
      gitOps.fetchGitStatus(),
      gitOps.fetchBranches(),
      gitOps.fetchRemoteStatus(),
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
        ...(status.untracked || []),
      ]);
      setSelectedFiles(allFiles);

      // Fetch diffs for changed files
      const filesToFetch = [...allFiles];
      for (const file of filesToFetch) {
        fetchDiffForFile(file);
      }
    }

    // Map Branch[] to string[] (just branch names)
    const branchNames = branchList.map((b: Branch) => b.name);
    setBranches(branchNames);
    setRemoteStatus(remoteInfo);
  }, [fetchDiffForFile, gitOps]);

  // Load data when project changes
  useEffect(() => {
    if (selectedProject) {
      loadGitData();
    }
  }, [activeView, loadGitData, selectedProject]);

  // File selection operations
  const toggleFileSelected = (filePath: string): void => {
    setSelectedFiles((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(filePath)) {
        newSet.delete(filePath);
      } else {
        newSet.add(filePath);
      }
      return newSet;
    });
  };

  const selectAllFiles = (): void => {
    if (!gitStatus) return;
    const allFiles = new Set([
      ...(gitStatus?.modified || []),
      ...(gitStatus?.added || []),
      ...(gitStatus?.deleted || []),
      ...(gitStatus?.untracked || []),
    ]);
    setSelectedFiles(allFiles);
  };

  const deselectAllFiles = (): void => {
    setSelectedFiles(new Set());
  };

  // File expansion operations
  const toggleFileExpanded = (filePath: string): void => {
    setExpandedFiles((prev) => {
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
  const handleFileOperationSuccess = (filePath: string): void => {
    // Remove from selected files and refresh status
    setSelectedFiles((prev) => {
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
    setGitStatus,
  };
}
