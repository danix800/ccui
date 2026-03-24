import { History, RefreshCw } from 'lucide-react';
import React from 'react';

import CommitHistoryItem from '@/features/git/components/CommitHistoryItem';

export interface RefInfo {
  type: 'head' | 'branch' | 'remote' | 'tag';
  name: string;
}

export interface Commit {
  hash: string;
  message: string;
  author: string;
  date: string;
  files?: string[];
  stats?: string;
  refs?: RefInfo[];
}

interface CommitDiffs {
  [commitHash: string]: string;
}

interface GitOps {
  isLoading?: boolean;
}

interface GitHistoryViewProps {
  commitDiffs?: CommitDiffs;
  expandedCommits?: Set<string>;
  gitOps?: GitOps;
  isMobile?: boolean;
  onToggleCommitExpanded?: (commitHash: string) => void;
  recentCommits?: Commit[];
  wrapText?: boolean;
}

const GitHistoryView: React.FC<GitHistoryViewProps> = ({
  recentCommits,
  expandedCommits,
  commitDiffs,
  isMobile,
  wrapText,
  gitOps,
  onToggleCommitExpanded,
}) => {
  if (gitOps?.isLoading) {
    return (
      <div className="flex items-center justify-center h-32">
        <RefreshCw className="w-6 h-6 animate-spin text-gray-400" />
      </div>
    );
  }

  if (!recentCommits || recentCommits.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-32 text-gray-500 dark:text-gray-400">
        <History className="w-12 h-12 mb-2 opacity-50" />
        <p className="text-sm">No commits found</p>
      </div>
    );
  }

  return (
    <div className={isMobile ? 'pb-4' : ''}>
      {recentCommits.map((commit: Commit) => (
        <CommitHistoryItem
          key={commit.hash}
          commit={commit}
          isExpanded={expandedCommits?.has(commit.hash) ?? false}
          diff={commitDiffs?.[commit.hash]}
          onToggleExpanded={() => onToggleCommitExpanded?.(commit.hash)}
          isMobile={isMobile}
          wrapText={wrapText}
        />
      ))}
    </div>
  );
};

export default GitHistoryView;
