// Git feature public API

// Main components
export { default as GitPanel } from './components/GitPanel.jsx';
export { default as GitSettings } from './components/GitSettings.jsx';
export { default as BranchSelector } from './components/BranchSelector.jsx';
export { default as NewBranchModal } from './components/NewBranchModal.jsx';
export { default as CommitArea } from './components/CommitArea.jsx';
export { default as CommitHistoryItem } from './components/CommitHistoryItem.jsx';
export { default as DiffViewer } from './components/DiffViewer.jsx';
export { default as FileChangeItem } from './components/FileChangeItem.jsx';

// Hooks
export { default as useGitConfig } from './hooks/useGitConfig.js';
export { useGitOperations } from './hooks/useGitOperations.js';
export { useGithubTokens } from './hooks/useGithubTokens.js';

export const FEATURE_NAME = 'git';