import React from 'react';

import type { OutlineTreeNode as OutlineTreeNodeType } from '@shared/models/api/messages';

interface BranchContainerProps {
  node: OutlineTreeNodeType;
  isCollapsed: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

const BranchContainerInner: React.FC<BranchContainerProps> = ({
  node,
  isCollapsed,
  onToggle,
  children,
}) => {
  const isActive = node.isActiveBranch;
  const borderColor = isActive
    ? 'border-green-400 dark:border-green-600'
    : 'border-gray-300 dark:border-gray-600';
  const label =
    node.forkType === 'rewind'
      ? 'rewind'
      : node.forkType === 'parallel_tools'
        ? 'parallel'
        : node.forkType === 'auto_continue'
          ? 'continue'
          : node.forkType || 'branch';

  return (
    <div className={`ml-2 border-l-2 ${borderColor}`}>
      <button
        onClick={onToggle}
        className="flex items-center gap-1 px-2 py-0.5 text-[10px] text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 transition-colors w-full"
      >
        <span
          style={{ transform: isCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }}
          className="transition-transform"
        >
          ▼
        </span>
        <span className={isActive ? 'text-green-500 dark:text-green-400 font-medium' : ''}>
          {label}
          {isActive ? ' ✦' : ''}
        </span>
      </button>
      {!isCollapsed && <div>{children}</div>}
    </div>
  );
};

export const BranchContainer = React.memo(BranchContainerInner);
