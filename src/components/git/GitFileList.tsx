import { GitCommit, GitBranch, RefreshCw } from 'lucide-react';
import React from 'react';

import FileChangeItem from '../../features/git/components/FileChangeItem';

interface GitStatus {
  hasCommits?: boolean;
  modified?: string[];
  added?: string[];
  deleted?: string[];
  untracked?: string[];
}

interface GitOps {
  isLoading?: boolean;
  isCreatingInitialCommit?: boolean;
}

interface ConfirmActionPayload {
  type: string;
  file?: string;
  message: string;
}

interface GitFileListProps {
  expandedFiles?: Set<string>;
  gitDiff?: Record<string, string>;
  gitOps?: GitOps;
  gitStatus?: GitStatus | null;
  isMobile?: boolean;
  onConfirmAction?: (payload: ConfirmActionPayload) => void;
  onCreateInitialCommit?: () => void;
  onFileOpen?: (filePath: string) => void;
  onToggleExpanded?: (filePath: string) => void;
  onToggleSelected?: (filePath: string) => void;
  onWrapToggle?: (wrap: boolean) => void;
  selectedFiles?: Set<string>;
  wrapText?: boolean;
}

const GitFileList: React.FC<GitFileListProps> = ({
  gitStatus,
  gitDiff,
  selectedFiles,
  expandedFiles,
  isMobile,
  wrapText,
  gitOps,
  onToggleExpanded,
  onToggleSelected,
  onFileOpen,
  onConfirmAction,
  onWrapToggle,
  onCreateInitialCommit,
}) => {
  if (gitOps?.isLoading) {
    return (
      <div className="flex items-center justify-center h-32">
        <RefreshCw className="w-6 h-6 animate-spin text-gray-400" />
      </div>
    );
  }

  if (gitStatus?.hasCommits === false) {
    return (
      <div className="flex flex-col items-center justify-center p-8 text-center">
        <GitBranch className="w-16 h-16 mb-4 opacity-30 text-gray-400 dark:text-gray-500" />
        <h3 className="text-lg font-medium mb-2 text-gray-900 dark:text-white">No commits yet</h3>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-6 max-w-md">
          This repository doesn't have any commits yet. Create your first commit to start tracking
          changes.
        </p>
        <button
          onClick={onCreateInitialCommit}
          disabled={gitOps?.isCreatingInitialCommit}
          className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
        >
          {gitOps?.isCreatingInitialCommit ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>Creating Initial Commit...</span>
            </>
          ) : (
            <>
              <GitCommit className="w-4 h-4" />
              <span>Create Initial Commit</span>
            </>
          )}
        </button>
      </div>
    );
  }

  if (
    !gitStatus ||
    (!gitStatus.modified?.length &&
      !gitStatus.added?.length &&
      !gitStatus.deleted?.length &&
      !gitStatus.untracked?.length)
  ) {
    return (
      <div className="flex flex-col items-center justify-center h-32 text-gray-500 dark:text-gray-400">
        <GitCommit className="w-12 h-12 mb-2 opacity-50" />
        <p className="text-sm">No changes detected</p>
      </div>
    );
  }

  return (
    <div className={isMobile ? 'pb-4' : ''}>
      {gitStatus?.modified?.map((file: string) => (
        <FileChangeItem
          key={file}
          filePath={file}
          status="M"
          isExpanded={expandedFiles?.has(file) ?? false}
          isSelected={selectedFiles?.has(file) ?? false}
          diff={gitDiff?.[file]}
          isMobile={isMobile}
          wrapText={wrapText}
          onToggleExpanded={onToggleExpanded}
          onToggleSelected={onToggleSelected}
          onFileOpen={onFileOpen}
          onConfirmAction={onConfirmAction}
          onWrapToggle={onWrapToggle}
        />
      ))}
      {gitStatus?.added?.map((file: string) => (
        <FileChangeItem
          key={file}
          filePath={file}
          status="A"
          isExpanded={expandedFiles?.has(file) ?? false}
          isSelected={selectedFiles?.has(file) ?? false}
          diff={gitDiff?.[file]}
          isMobile={isMobile}
          wrapText={wrapText}
          onToggleExpanded={onToggleExpanded}
          onToggleSelected={onToggleSelected}
          onFileOpen={onFileOpen}
          onConfirmAction={onConfirmAction}
          onWrapToggle={onWrapToggle}
        />
      ))}
      {gitStatus?.deleted?.map((file: string) => (
        <FileChangeItem
          key={file}
          filePath={file}
          status="D"
          isExpanded={expandedFiles?.has(file) ?? false}
          isSelected={selectedFiles?.has(file) ?? false}
          diff={gitDiff?.[file]}
          isMobile={isMobile}
          wrapText={wrapText}
          onToggleExpanded={onToggleExpanded}
          onToggleSelected={onToggleSelected}
          onFileOpen={onFileOpen}
          onConfirmAction={onConfirmAction}
          onWrapToggle={onWrapToggle}
        />
      ))}
      {gitStatus?.untracked?.map((file: string) => (
        <FileChangeItem
          key={file}
          filePath={file}
          status="U"
          isExpanded={expandedFiles?.has(file) ?? false}
          isSelected={selectedFiles?.has(file) ?? false}
          diff={gitDiff?.[file]}
          isMobile={isMobile}
          wrapText={wrapText}
          onToggleExpanded={onToggleExpanded}
          onToggleSelected={onToggleSelected}
          onFileOpen={onFileOpen}
          onConfirmAction={onConfirmAction}
          onWrapToggle={onWrapToggle}
        />
      ))}
    </div>
  );
};

export default GitFileList;
