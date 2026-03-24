import { ChevronDown, ChevronRight, GitBranch, Tag } from 'lucide-react';
import React from 'react';

import DiffViewer from '@/features/git/components/DiffViewer';

import type { Commit, RefInfo } from '@/components/git/GitHistoryView';

interface CommitHistoryItemProps {
  commit: Commit;
  diff?: string;
  isExpanded?: boolean;
  isMobile?: boolean;
  onToggleExpanded?: () => void;
  wrapText?: boolean;
}

const badgeStyles: Record<RefInfo['type'], string> = {
  head: 'bg-orange-500/20 text-orange-400 border-orange-500/30',
  branch: 'bg-green-500/20 text-green-400 border-green-500/30',
  tag: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
  remote: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
};

const RefBadge: React.FC<{ info: RefInfo }> = ({ info }) => {
  const style = badgeStyles[info.type];
  return (
    <span
      className={`text-xs px-1.5 py-0.5 rounded border font-mono inline-flex items-center gap-1 ${style}`}
    >
      {info.type === 'tag' ? (
        <Tag className="w-2.5 h-2.5" />
      ) : (
        <GitBranch className="w-2.5 h-2.5" />
      )}
      {info.name}
    </span>
  );
};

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
              <div className="flex flex-wrap items-center gap-1 mt-1">
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  {commit.author} • {commit.date}
                </span>
                {commit.refs?.map((refInfo, i) => (
                  <RefBadge key={i} info={refInfo} />
                ))}
              </div>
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
