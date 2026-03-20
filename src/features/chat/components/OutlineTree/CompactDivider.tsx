import React from 'react';

import type { OutlineTreeNode } from '@shared/models/api/messages';

interface CompactDividerProps {
  node: OutlineTreeNode;
}

const CompactDividerInner: React.FC<CompactDividerProps> = ({ node }) => {
  const meta = node.compactMetadata;
  return (
    <div className="flex items-center gap-2 px-3 border-b border-dashed border-gray-100 dark:border-gray-800">
      <div className="flex-1 border-t border-dashed border-amber-300 dark:border-amber-700" />
      <span className="text-[10px] text-amber-600 dark:text-amber-400 whitespace-nowrap">
        compact{meta?.trigger === 'manual' ? ' (manual)' : ''}
        {meta?.preTokens ? ` · ${Math.round(meta.preTokens / 1000)}k tokens` : ''}
      </span>
      <div className="flex-1 border-t border-dashed border-amber-300 dark:border-amber-700" />
    </div>
  );
};

export const CompactDivider = React.memo(CompactDividerInner);
