import { ChevronDown, ChevronRight } from 'lucide-react';
import React from 'react';

import DiffViewer from '@/features/git/components/DiffViewer';

import type { Commit } from '@/components/git/GitHistoryView';

interface CommitHistoryItemProps {
  commit: Commit;
  diff?: string;
  isExpanded?: boolean;
  isMobile?: boolean;
  onToggleExpanded?: () => void;
  wrapText?: boolean;
}

/**
 * CommitHistoryItem Component
 * Displays a single commit in the git history with expandable diff
 */
const CommitHistoryItem: React.FC<CommitHistoryItemProps> = ({
  commit,
  isExpanded,
  diff,
  onToggleExpanded,
  isMobile,
  wrapText,
}) => {
  return (
    <div className="border-b border-gray-200 dark:border-gray-700 last:border-0">
      <div
        className="flex items-start p-3 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
        onClick={onToggleExpanded}
      >
        <div className="mr-2 mt-1 p-0.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded">
          {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                {commit.message}
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                {commit.author} • {commit.date}
              </p>
            </div>
            <span className="text-xs font-mono text-gray-400 dark:text-gray-500 flex-shrink-0">
              {commit.hash.substring(0, 7)}
            </span>
          </div>
        </div>
      </div>
      {isExpanded && diff && (
        <div className="bg-gray-50 dark:bg-gray-900">
          <div className="max-h-96 overflow-y-auto p-2">
            <div className="text-xs font-mono text-gray-600 dark:text-gray-400 mb-2">
              {commit.stats}
            </div>
            <DiffViewer diff={diff} fileName="commit" isMobile={isMobile} wrapText={wrapText} />
          </div>
        </div>
      )}
    </div>
  );
};

export default CommitHistoryItem;
