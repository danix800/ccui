import useGitCommit from './git/useGitCommit.js';
import useGitBranch from './git/useGitBranch.js';
import useGitRemote from './git/useGitRemote.js';
import useGitInfo from './git/useGitInfo.js';
import useGitFile from './git/useGitFile.js';

/**
 * Custom hook for Git operations
 * Composes all git-related sub-hooks into a unified API
 */
export const useGitOperations = (selectedProject) => {
  // Initialize sub-hooks
  const gitCommit = useGitCommit(selectedProject);
  const gitBranch = useGitBranch(selectedProject);
  const gitRemote = useGitRemote(selectedProject);
  const gitInfo = useGitInfo(selectedProject);
  const gitFile = useGitFile(selectedProject);

  return {
    // State from all sub-hooks
    isLoading: gitInfo.isLoading,
    isFetching: gitRemote.isFetching,
    isPulling: gitRemote.isPulling,
    isPushing: gitRemote.isPushing,
    isPublishing: gitRemote.isPublishing,
    isCommitting: gitCommit.isCommitting,
    isCreatingBranch: gitBranch.isCreatingBranch,
    isCreatingInitialCommit: gitCommit.isCreatingInitialCommit,
    isGeneratingMessage: gitCommit.isGeneratingMessage,

    // Operations from all sub-hooks
    // Info operations
    fetchGitStatus: gitInfo.fetchGitStatus,
    fetchRecentCommits: gitInfo.fetchRecentCommits,
    fetchFileDiff: gitInfo.fetchFileDiff,
    fetchCommitDiff: gitInfo.fetchCommitDiff,
    handleFileOpen: gitInfo.handleFileOpen,

    // Branch operations
    fetchBranches: gitBranch.fetchBranches,
    switchBranch: gitBranch.switchBranch,
    createBranch: gitBranch.createBranch,

    // Remote operations
    fetchRemoteStatus: gitRemote.fetchRemoteStatus,
    handleFetch: gitRemote.handleFetch,
    handlePull: gitRemote.handlePull,
    handlePush: gitRemote.handlePush,
    handlePublish: gitRemote.handlePublish,

    // Commit operations
    handleCommit: gitCommit.handleCommit,
    createInitialCommit: gitCommit.createInitialCommit,
    generateCommitMessage: gitCommit.generateCommitMessage,

    // File operations
    discardChanges: gitFile.discardChanges,
    deleteUntrackedFile: gitFile.deleteUntrackedFile
  };
};

export default useGitOperations;