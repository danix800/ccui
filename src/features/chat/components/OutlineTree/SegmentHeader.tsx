import React from 'react';

import type { OutlineTreeNode } from '@shared/models/api/messages';

interface SegmentHeaderProps {
  node: OutlineTreeNode;
  isCollapsed: boolean;
  onToggle: () => void;
}

const SegmentHeaderInner: React.FC<SegmentHeaderProps> = ({ node, isCollapsed, onToggle }) => {
  const meta = node.compactMetadata;
  return (
    <button
      onClick={onToggle}
      className="w-full flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors border-b border-gray-100 dark:border-gray-800"
    >
      <span
        className="text-[10px] transition-transform"
        style={{ transform: isCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }}
      >
        ▼
      </span>
      <span>{node.content}</span>
      {meta && (
        <span className="ml-auto text-[10px] text-amber-500 dark:text-amber-400">
          {meta.trigger === 'manual' ? '📌' : '⚡'}
        </span>
      )}
    </button>
  );
};

export const SegmentHeader = React.memo(SegmentHeaderInner);
