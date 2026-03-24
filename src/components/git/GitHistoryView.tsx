import { History, Loader2, RefreshCw } from 'lucide-react';
import React, { useCallback, useState } from 'react';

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
  hasMore?: boolean;
  isMobile?: boolean;
  onLoadMore?: () => Promise<void> | void;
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
  hasMore,
  onLoadMore,
  onToggleCommitExpanded,
}) => {
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const handleLoadMore = useCallback(async () => {
    if (!onLoadMore || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      await onLoadMore();
    } finally {
      setIsLoadingMore(false);
    }
  }, [onLoadMore, isLoadingMore]);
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
      {hasMore && onLoadMore && (
        <button
          onClick={handleLoadMore}
          disabled={isLoadingMore}
          className="w-full py-2 text-xs text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors disabled:opacity-50"
        >
          {isLoadingMore ? (
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="w-3 h-3 animate-spin" />
              Loading...
            </span>
          ) : (
            'Load more...'
          )}
        </button>
      )}
    </div>
  );
};

export default GitHistoryView;
