// Git feature public API

// Main components
export { default as GitPanel } from '@/features/git/components/GitPanel';
export { default as GitSettings } from '@/features/git/components/GitSettings';
export { default as BranchSelector } from '@/features/git/components/BranchSelector';
export { default as NewBranchModal } from '@/features/git/components/NewBranchModal';
export { default as CommitArea } from '@/features/git/components/CommitArea';
export { default as CommitHistoryItem } from '@/features/git/components/CommitHistoryItem';
export { default as DiffViewer } from '@/features/git/components/DiffViewer';
export { default as FileChangeItem } from '@/features/git/components/FileChangeItem';

// Hooks
export { default as useGitConfig } from '@/features/git/hooks/useGitConfig';
export { useGitOperations } from '@/features/git/hooks/useGitOperations';
export { useGithubTokens } from '@/features/git/hooks/useGithubTokens';

export const FEATURE_NAME = 'git';
