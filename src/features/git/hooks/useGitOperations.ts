import { useState, useCallback } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type { DiffInfo } from '@/hooks/useCodeEditor';
import type { ProjectViewModel } from '@shared/models';

const log = createLogger('useGitOperations');

interface GitStatus {
  error?: string;
  details?: string;
}

interface Commit {
  hash: string;
  message: string;
  author: string;
  date: string;
}

interface ApiResponse {
  success?: boolean;
  error?: string;
}

interface CommitsResponse {
  error?: string;
  commits?: Commit[];
}

interface BranchesResponse {
  error?: string;
  branches?: string[];
}

interface DiffResponse {
  error?: string;
  diff?: string;
}

interface FileWithDiffResponse {
  error?: string;
  oldContent?: string;
  currentContent?: string;
}

interface GenerateMessageResponse {
  message?: string;
  error?: string;
}

interface RemoteStatus {
  ahead?: number;
  behind?: number;
  hasRemote?: boolean;
}

interface UseGitOperationsReturn {
  // State from all operations
  isLoading: boolean;
  isFetching: boolean;
  isPulling: boolean;
  isPushing: boolean;
  isPublishing: boolean;
  isCommitting: boolean;
  isCreatingBranch: boolean;
  isCreatingInitialCommit: boolean;
  isGeneratingMessage: boolean;

  // Info operations
  fetchGitStatus: () => Promise<GitStatus | null>;
  fetchRecentCommits: (limit?: number) => Promise<Commit[]>;
  fetchFileDiff: (filePath: string) => Promise<string | null>;
  fetchCommitDiff: (commitHash: string) => Promise<string | null>;
  handleFileOpen: (
    filePath: string,
    onFileOpen: (path: string, diffInfo?: DiffInfo) => void
  ) => Promise<void>;

  // Branch operations
  fetchBranches: () => Promise<string[]>;
  switchBranch: (branchName: string) => Promise<boolean>;
  createBranch: (branchName: string) => Promise<boolean>;

  // Remote operations
  fetchRemoteStatus: () => Promise<RemoteStatus | null>;
  handleFetch: () => Promise<boolean>;
  handlePull: () => Promise<boolean>;
  handlePush: () => Promise<boolean>;
  handlePublish: (currentBranch: string) => Promise<boolean>;

  // Commit operations
  handleCommit: (commitMessage: string, selectedFiles: Set<string>) => Promise<boolean>;
  createInitialCommit: () => Promise<boolean>;
  generateCommitMessage: (selectedFiles: Set<string>, provider: string) => Promise<string | null>;

  // File operations
  discardChanges: (filePath: string) => Promise<boolean>;
  deleteUntrackedFile: (filePath: string) => Promise<boolean>;
}

/**
 * Custom hook for Git operations
 * Consolidated from useGitInfo, useGitBranch, useGitCommit, useGitRemote, and useGitFile
 */
export const useGitOperations = (
  selectedProject: ProjectViewModel | null
): UseGitOperationsReturn => {
  // === Info State ===
  const [isLoading, setIsLoading] = useState<boolean>(false);

  // === Branch State ===
  const [isCreatingBranch, setIsCreatingBranch] = useState<boolean>(false);

  // === Commit State ===
  const [isCommitting, setIsCommitting] = useState<boolean>(false);
  const [isCreatingInitialCommit, setIsCreatingInitialCommit] = useState<boolean>(false);
  const [isGeneratingMessage, setIsGeneratingMessage] = useState<boolean>(false);

  // === Remote State ===
  const [isFetching, setIsFetching] = useState<boolean>(false);
  const [isPulling, setIsPulling] = useState<boolean>(false);
  const [isPushing, setIsPushing] = useState<boolean>(false);
  const [isPublishing, setIsPublishing] = useState<boolean>(false);

  // === Info Operations ===

  // Fetch git status
  const fetchGitStatus = useCallback(async (): Promise<GitStatus | null> => {
    if (!selectedProject) return null;

    setIsLoading(true);
    try {
      const response = await authenticatedFetch(
        `/api/git/status?project=${encodeURIComponent(selectedProject.name)}`
      );
      const data: GitStatus = await response.json();

      if (data.error) {
        log.error('git status error', { error: data.error });
        return { error: data.error, details: data.details };
      } else {
        return data;
      }
    } catch (error) {
      log.error('failed to fetch git status', { err: error });
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [selectedProject]);

  // Fetch recent commits
  const fetchRecentCommits = useCallback(
    async (limit: number = 10): Promise<Commit[]> => {
      if (!selectedProject) return [];

      try {
        const response = await authenticatedFetch(
          `/api/git/commits?project=${encodeURIComponent(selectedProject.name)}&limit=${limit}`
        );
        const data: CommitsResponse = await response.json();

        return !data.error && data.commits ? data.commits : [];
      } catch (error) {
        log.error('failed to fetch commits', { err: error });
        return [];
      }
    },
    [selectedProject]
  );

  // Fetch file diff
  const fetchFileDiff = useCallback(
    async (filePath: string): Promise<string | null> => {
      if (!selectedProject || !filePath) return null;

      try {
        const response = await authenticatedFetch(
          `/api/git/diff?project=${encodeURIComponent(selectedProject.name)}&file=${encodeURIComponent(filePath)}`
        );
        const data: DiffResponse = await response.json();

        if (!data.error && data.diff) {
          return data.diff;
        }
        return null;
      } catch (error) {
        log.error('failed to fetch file diff', { err: error });
        return null;
      }
    },
    [selectedProject]
  );

  // Fetch commit diff
  const fetchCommitDiff = useCallback(
    async (commitHash: string): Promise<string | null> => {
      if (!selectedProject || !commitHash) return null;

      try {
        const response = await authenticatedFetch(
          `/api/git/commit-diff?project=${encodeURIComponent(selectedProject.name)}&commit=${commitHash}`
        );
        const data: DiffResponse = await response.json();

        return !data.error && data.diff ? data.diff : null;
      } catch (error) {
        log.error('failed to fetch commit diff', { err: error });
        return null;
      }
    },
    [selectedProject]
  );

  // Handle file open with diff
  const handleFileOpen = useCallback(
    async (
      filePath: string,
      onFileOpen: (path: string, diffInfo?: DiffInfo) => void
    ): Promise<void> => {
      if (!onFileOpen || !selectedProject || !filePath) return;

      try {
        // Fetch file content with diff information
        const response = await authenticatedFetch(
          `/api/git/file-with-diff?project=${encodeURIComponent(selectedProject.name)}&file=${encodeURIComponent(filePath)}`
        );
        const data: FileWithDiffResponse = await response.json();

        if (data.error) {
          log.error('failed to fetch file with diff', { error: data.error });
          // Fallback: open without diff info
          onFileOpen(filePath);
          return;
        }

        // Create diffInfo object for CodeEditor
        const diffInfo: DiffInfo = {
          old_string: data.oldContent || '',
          new_string: data.currentContent || '',
        };

        // Open file with diff information
        onFileOpen(filePath, diffInfo);
      } catch (error) {
        log.error('failed to open file', { err: error });
        // Fallback: open without diff info
        onFileOpen(filePath);
      }
    },
    [selectedProject]
  );

  // === Branch Operations ===

  // Fetch branches
  const fetchBranches = useCallback(async (): Promise<string[]> => {
    if (!selectedProject) return [];

    try {
      const response = await authenticatedFetch(
        `/api/git/branches?project=${encodeURIComponent(selectedProject.name)}`
      );
      const data: BranchesResponse = await response.json();

      return !data.error && data.branches ? data.branches : [];
    } catch (error) {
      log.error('failed to fetch branches', { err: error });
      return [];
    }
  }, [selectedProject]);

  // Switch branch
  const switchBranch = useCallback(
    async (branchName: string): Promise<boolean> => {
      if (!selectedProject) return false;

      try {
        const response = await authenticatedFetch('/api/git/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            project: selectedProject.name,
            branch: branchName,
          }),
        });

        const data: ApiResponse = await response.json();
        if (data.success) {
          return true;
        } else {
          log.error('failed to switch branch', { error: data.error });
          return false;
        }
      } catch (error) {
        log.error('error switching branch', { err: error });
        return false;
      }
    },
    [selectedProject]
  );

  // Create branch
  const createBranch = useCallback(
    async (branchName: string): Promise<boolean> => {
      if (!selectedProject || !branchName.trim()) return false;

      setIsCreatingBranch(true);
      try {
        const response = await authenticatedFetch('/api/git/create-branch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            project: selectedProject.name,
            branch: branchName.trim(),
          }),
        });

        const data: ApiResponse = await response.json();
        if (data.success) {
          return true;
        } else {
          log.error('failed to create branch', { error: data.error });
          return false;
        }
      } catch (error) {
        log.error('error creating branch', { err: error });
        return false;
      } finally {
        setIsCreatingBranch(false);
      }
    },
    [selectedProject]
  );

  // === Commit Operations ===

  // Handle commit
  const handleCommit = useCallback(
    async (commitMessage: string, selectedFiles: Set<string>): Promise<boolean> => {
      if (!selectedProject || !commitMessage.trim() || selectedFiles.size === 0) return false;

      setIsCommitting(true);
      try {
        const response = await authenticatedFetch('/api/git/commit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            project: selectedProject.name,
            message: commitMessage,
            files: Array.from(selectedFiles),
          }),
        });

        const data: ApiResponse = await response.json();
        if (data.success) {
          return true;
        } else {
          log.error('commit failed', { error: data.error });
          return false;
        }
      } catch (error) {
        log.error('error committing changes', { err: error });
        return false;
      } finally {
        setIsCommitting(false);
      }
    },
    [selectedProject]
  );

  // Create initial commit
  const createInitialCommit = useCallback(async (): Promise<boolean> => {
    if (!selectedProject) return false;

    setIsCreatingInitialCommit(true);
    try {
      const response = await authenticatedFetch('/api/git/initial-commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name,
        }),
      });

      const data: ApiResponse = await response.json();
      if (data.success) {
        return true;
      } else {
        log.error('initial commit failed', { error: data.error });
        alert(data.error || 'Failed to create initial commit');
        return false;
      }
    } catch (error) {
      log.error('error creating initial commit', { err: error });
      alert('Failed to create initial commit');
      return false;
    } finally {
      setIsCreatingInitialCommit(false);
    }
  }, [selectedProject]);

  // Generate commit message
  const generateCommitMessage = useCallback(
    async (selectedFiles: Set<string>, provider: string): Promise<string | null> => {
      if (!selectedProject || selectedFiles.size === 0) return null;

      setIsGeneratingMessage(true);
      try {
        const response = await authenticatedFetch('/api/git/generate-commit-message', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            project: selectedProject.name,
            files: Array.from(selectedFiles),
            provider: provider,
          }),
        });

        const data: GenerateMessageResponse = await response.json();
        if (data.message) {
          return data.message;
        } else {
          log.error('failed to generate commit message', { error: data.error });
          return null;
        }
      } catch (error) {
        log.error('error generating commit message', { err: error });
        return null;
      } finally {
        setIsGeneratingMessage(false);
      }
    },
    [selectedProject]
  );

  // === Remote Operations ===

  // Fetch remote status
  const fetchRemoteStatus = useCallback(async (): Promise<RemoteStatus | null> => {
    if (!selectedProject) return null;

    try {
      const response = await authenticatedFetch(
        `/api/git/remote-status?project=${encodeURIComponent(selectedProject.name)}`
      );
      const data = await response.json();

      return !data.error ? data : null;
    } catch (error) {
      log.error('failed to fetch remote status', { err: error });
      return null;
    }
  }, [selectedProject]);

  // Handle fetch
  const handleFetch = useCallback(async (): Promise<boolean> => {
    if (!selectedProject) return false;

    setIsFetching(true);
    try {
      const response = await authenticatedFetch('/api/git/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name,
        }),
      });

      const data: ApiResponse = await response.json();
      if (data.success) {
        return true;
      } else {
        log.error('fetch failed', { error: data.error });
        return false;
      }
    } catch (error) {
      log.error('error fetching from remote', { err: error });
      return false;
    } finally {
      setIsFetching(false);
    }
  }, [selectedProject]);

  // Handle pull
  const handlePull = useCallback(async (): Promise<boolean> => {
    if (!selectedProject) return false;

    setIsPulling(true);
    try {
      const response = await authenticatedFetch('/api/git/pull', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name,
        }),
      });

      const data: ApiResponse = await response.json();
      if (data.success) {
        return true;
      } else {
        log.error('pull failed', { error: data.error });
        return false;
      }
    } catch (error) {
      log.error('error pulling from remote', { err: error });
      return false;
    } finally {
      setIsPulling(false);
    }
  }, [selectedProject]);

  // Handle push
  const handlePush = useCallback(async (): Promise<boolean> => {
    if (!selectedProject) return false;

    setIsPushing(true);
    try {
      const response = await authenticatedFetch('/api/git/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: selectedProject.name,
        }),
      });

      const data: ApiResponse = await response.json();
      if (data.success) {
        return true;
      } else {
        log.error('push failed', { error: data.error });
        return false;
      }
    } catch (error) {
      log.error('error pushing to remote', { err: error });
      return false;
    } finally {
      setIsPushing(false);
    }
  }, [selectedProject]);

  // Handle publish
  const handlePublish = useCallback(
    async (currentBranch: string): Promise<boolean> => {
      if (!selectedProject || !currentBranch) return false;

      setIsPublishing(true);
      try {
        const response = await authenticatedFetch('/api/git/publish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            project: selectedProject.name,
            branch: currentBranch,
          }),
        });

        const data: ApiResponse = await response.json();
        if (data.success) {
          return true;
        } else {
          log.error('publish failed', { error: data.error });
          return false;
        }
      } catch (error) {
        log.error('error publishing branch', { err: error });
        return false;
      } finally {
        setIsPublishing(false);
      }
    },
    [selectedProject]
  );

  // === File Operations ===

  // Discard changes
  const discardChanges = useCallback(
    async (filePath: string): Promise<boolean> => {
      if (!selectedProject || !filePath) return false;

      try {
        const response = await authenticatedFetch('/api/git/discard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            project: selectedProject.name,
            file: filePath,
          }),
        });

        const data: ApiResponse = await response.json();
        if (data.success) {
          return true;
        } else {
          log.error('discard failed', { error: data.error });
          return false;
        }
      } catch (error) {
        log.error('error discarding changes', { err: error });
        return false;
      }
    },
    [selectedProject]
  );

  // Delete untracked file
  const deleteUntrackedFile = useCallback(
    async (filePath: string): Promise<boolean> => {
      if (!selectedProject || !filePath) return false;

      try {
        const response = await authenticatedFetch('/api/git/delete-untracked', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            project: selectedProject.name,
            file: filePath,
          }),
        });

        const data: ApiResponse = await response.json();
        if (data.success) {
          return true;
        } else {
          log.error('delete failed', { error: data.error });
          return false;
        }
      } catch (error) {
        log.error('error deleting untracked file', { err: error });
        return false;
      }
    },
    [selectedProject]
  );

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
    deleteUntrackedFile,
  };
};

export default useGitOperations;
