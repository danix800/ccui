import React from 'react';

import type { OutlineTreeNode as OutlineTreeNodeType } from '@shared/models/api/messages';

interface BranchContainerProps {
  node: OutlineTreeNodeType;
  isCollapsed: boolean;
  onToggle: () => void;
  onSwitchBranch: (path: string[], segmentIndex: number, label?: string) => void;
  ancestorPath: string[];
  segmentIndex: number;
  children: React.ReactNode;
}

/**
 * Collect all message node IDs in a subtree (for building branch path).
 */
function collectBranchIds(node: OutlineTreeNodeType): string[] {
  const ids: string[] = [];
  function walk(n: OutlineTreeNodeType) {
    if (n.type !== 'branch' && n.type !== 'segment' && n.type !== 'fork_point') {
      ids.push(n.id);
    }
    for (const child of n.children) walk(child);
  }
  walk(node);
  return ids;
}

const BranchContainerInner: React.FC<BranchContainerProps> = ({
  node,
  isCollapsed,
  onToggle,
  onSwitchBranch,
  ancestorPath,
  segmentIndex,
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

  const handleClick = () => {
    if (!isActive) {
      // Switch to this abandoned branch: ancestors + all IDs in this branch subtree
      const branchIds = collectBranchIds(node);
      const fullPath = [...ancestorPath, ...branchIds];
      onSwitchBranch(fullPath, segmentIndex, label);
    }
    // Always toggle collapse
    onToggle();
  };

  return (
    <div className={`ml-2 border-l-2 ${borderColor}`}>
      <button
        onClick={handleClick}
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
