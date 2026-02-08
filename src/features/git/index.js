// Git feature public API

// Main components
export { default as GitPanel } from './components/GitPanel';
export { default as GitSettings } from './components/GitSettings';
export { default as BranchSelector } from './components/BranchSelector';
export { default as NewBranchModal } from './components/NewBranchModal';
export { default as CommitArea } from './components/CommitArea';
export { default as CommitHistoryItem } from './components/CommitHistoryItem';
export { default as DiffViewer } from './components/DiffViewer';
export { default as FileChangeItem } from './components/FileChangeItem';

// Hooks
export { default as useGitConfig } from './hooks/useGitConfig.js';
export { useGitOperations } from './hooks/useGitOperations.js';
export { useGithubTokens } from './hooks/useGithubTokens.js';

export const FEATURE_NAME = 'git';