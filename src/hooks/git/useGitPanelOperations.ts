import { useState, useEffect, useRef } from 'react';

import type { Dispatch, SetStateAction, RefObject } from 'react';

interface Commit {
  hash: string;
  message: string;
  author: string;
  date: string;
  files?: string[];
}

interface CommitDiffs {
  [commitHash: string]: string;
}

interface GitOperations {
  switchBranch: (branchName: string) => Promise<boolean>;
  createBranch: (branchName: string) => Promise<boolean>;
  fetchRecentCommits: (limit: number) => Promise<Commit[]>;
  handleCommit: (message: string, selectedFiles: Set<string>) => Promise<boolean>;
  createInitialCommit: () => Promise<boolean>;
  generateCommitMessage: (selectedFiles: Set<string>, provider: string) => Promise<string | null>;
  fetchCommitDiff: (commitHash: string) => Promise<string | null>;
}

interface UseGitPanelOperationsReturn {
  // Branch State
  showBranchDropdown: boolean;
  showNewBranchModal: boolean;
  newBranchName: string;
  dropdownRef: RefObject<HTMLDivElement>;

  // Branch Actions
  setShowBranchDropdown: Dispatch<SetStateAction<boolean>>;
  setNewBranchName: Dispatch<SetStateAction<string>>;
  handleSwitchBranch: (
    branchName: string,
    setCurrentBranch: Dispatch<SetStateAction<string>>
  ) => Promise<boolean>;
  handleCreateBranch: (setCurrentBranch: Dispatch<SetStateAction<string>>) => Promise<boolean>;
  openNewBranchModal: () => void;
  closeNewBranchModal: () => void;

  // Commit State
  commitMessage: string;
  recentCommits: Commit[];
  expandedCommits: Set<string>;
  commitDiffs: CommitDiffs;
  provider: string;

  // Commit Actions
  setCommitMessage: Dispatch<SetStateAction<string>>;
  loadCommitHistory: () => Promise<void>;
  loadMoreCommits: () => Promise<void>;
  hasMoreCommits: boolean;
  handleCommit: (selectedFiles: Set<string>) => Promise<boolean>;
  handleCreateInitialCommit: () => Promise<boolean>;
  handleGenerateCommitMessage: (selectedFiles: Set<string>) => Promise<boolean>;
  toggleCommitExpanded: (commitHash: string) => void;
  fetchCommitDiff: (commitHash: string) => Promise<void>;
}

/**
 * Hook for managing Git panel operations - branch selector and commit history
 * Consolidated from useBranchOperations and useCommitOperations
 */
export function useGitPanelOperations(
  gitOps: GitOperations,
  loadGitData: () => Promise<void>
): UseGitPanelOperationsReturn {
  // === Branch Operations State ===
  const [showBranchDropdown, setShowBranchDropdown] = useState<boolean>(false);
  const [showNewBranchModal, setShowNewBranchModal] = useState<boolean>(false);
  const [newBranchName, setNewBranchName] = useState<string>('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  // === Commit Operations State ===
  const [commitMessage, setCommitMessage] = useState<string>('');
  const [recentCommits, setRecentCommits] = useState<Commit[]>([]);
  const [expandedCommits, setExpandedCommits] = useState<Set<string>>(new Set());
  const [commitDiffs, setCommitDiffs] = useState<CommitDiffs>({});

  // Provider state for commit message generation
  const [provider, setProvider] = useState<string>(() => {
    return localStorage.getItem('selected-provider') || 'claude';
  });

  // Handle click outside dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent): void => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowBranchDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Listen for provider changes in localStorage
  useEffect(() => {
    const handleStorageChange = (): void => {
      const newProvider = localStorage.getItem('selected-provider') || 'claude';
      setProvider(newProvider);
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  // === Branch Operations ===
  const handleSwitchBranch = async (
    branchName: string,
    setCurrentBranch: Dispatch<SetStateAction<string>>
  ): Promise<boolean> => {
    const success = await gitOps.switchBranch(branchName);
    if (success) {
      setCurrentBranch(branchName);
      setShowBranchDropdown(false);
      loadGitData(); // Refresh status after branch switch
      return true;
    }
    return false;
  };

  const handleCreateBranch = async (
    setCurrentBranch: Dispatch<SetStateAction<string>>
  ): Promise<boolean> => {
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

  const openNewBranchModal = (): void => {
    setShowNewBranchModal(true);
    setShowBranchDropdown(false);
  };

  const closeNewBranchModal = (): void => {
    setShowNewBranchModal(false);
    setNewBranchName('');
  };

  // === Commit Operations ===
  const COMMIT_PAGE_SIZE = 10;

  const loadCommitHistory = async (): Promise<void> => {
    const commits = await gitOps.fetchRecentCommits(COMMIT_PAGE_SIZE);
    setRecentCommits(commits);
  };

  const loadMoreCommits = async (): Promise<void> => {
    const nextLimit = recentCommits.length + COMMIT_PAGE_SIZE;
    const commits = await gitOps.fetchRecentCommits(nextLimit);
    setRecentCommits(commits);
  };

  const hasMoreCommits = recentCommits.length > 0 && recentCommits.length % COMMIT_PAGE_SIZE === 0;

  const handleCommit = async (selectedFiles: Set<string>): Promise<boolean> => {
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

  const handleCreateInitialCommit = async (): Promise<boolean> => {
    const success = await gitOps.createInitialCommit();
    if (success) {
      loadGitData();
      return true;
    }
    return false;
  };

  const handleGenerateCommitMessage = async (selectedFiles: Set<string>): Promise<boolean> => {
    const message = await gitOps.generateCommitMessage(selectedFiles, provider);
    if (message) {
      setCommitMessage(message);
      return true;
    }
    return false;
  };

  const toggleCommitExpanded = (commitHash: string): void => {
    setExpandedCommits((prev) => {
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

  const fetchCommitDiff = async (commitHash: string): Promise<void> => {
    const diff = await gitOps.fetchCommitDiff(commitHash);
    if (diff) {
      setCommitDiffs((prev) => ({
        ...prev,
        [commitHash]: diff,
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
    loadMoreCommits,
    hasMoreCommits,
    handleCommit,
    handleCreateInitialCommit,
    handleGenerateCommitMessage,
    toggleCommitExpanded,
    fetchCommitDiff,
  };
}
