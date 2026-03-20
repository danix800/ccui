import React from 'react';
import { useTranslation } from 'react-i18next';

import type { OutlineTreeNode as OutlineTreeNodeType } from '@shared/models/api/messages';

interface BranchContainerProps {
  node: OutlineTreeNodeType;
  isCollapsed: boolean;
  onToggle: () => void;
  onSwitchBranch: (path: string[], segmentIndex: number, label?: string) => void;
  ancestorPath: string[];
  segmentIndex: number;
  /** Hierarchical label like "1", "2.1" — computed by computeBranchLabels */
  hierarchicalLabel?: string;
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

/**
 * Count message nodes and find earliest timestamp in subtree.
 */
function branchStats(node: OutlineTreeNodeType): { count: number; timestamp?: string } {
  let count = 0;
  let earliest: string | undefined;
  function walk(n: OutlineTreeNodeType) {
    if (n.type === 'user' || n.type === 'assistant' || n.type === 'system') {
      count++;
      if (n.timestamp && (!earliest || n.timestamp < earliest)) {
        earliest = n.timestamp;
      }
    }
    for (const child of n.children) walk(child);
  }
  walk(node);
  return { count, timestamp: earliest };
}

function formatBranchTime(timestamp?: string): string {
  if (!timestamp) return '';
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

const BranchContainerInner: React.FC<BranchContainerProps> = ({
  node,
  isCollapsed,
  onToggle,
  onSwitchBranch,
  ancestorPath,
  segmentIndex,
  hierarchicalLabel,
  children,
}) => {
  const { t } = useTranslation('chat');
  const isActive = node.isActiveBranch;
  const borderColor = isActive
    ? 'border-green-400 dark:border-green-600'
    : 'border-gray-300 dark:border-gray-600';

  const stats = branchStats(node);
  const time = formatBranchTime(stats.timestamp);
  const label = hierarchicalLabel
    ? `${t('outline.branch.label')} ${hierarchicalLabel}`
    : t('outline.branch.label');

  const handleClick = () => {
    if (!isActive) {
      const branchIds = collectBranchIds(node);
      const fullPath = [...ancestorPath, ...branchIds];
      onSwitchBranch(fullPath, segmentIndex, label);
    }
    onToggle();
  };

  return (
    <div className="ml-1">
      <button
        onClick={handleClick}
        className="flex items-center gap-1 px-2 py-0.5 text-[10px] text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 transition-colors w-full sticky z-[5] bg-white dark:bg-gray-900"
        style={{ top: '29px' }}
      >
        <span
          style={{ transform: isCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }}
          className="transition-transform"
        >
          ▼
        </span>
        <span className={isActive ? 'text-green-500 dark:text-green-400 font-medium' : ''}>
          {label} ({stats.count}){isActive ? ' ✦' : ''}
        </span>
        {time && (
          <span className="text-gray-400 dark:text-gray-500 font-normal ml-auto">{time}</span>
        )}
      </button>
      {!isCollapsed && <div className={`ml-3 border-l-2 ${borderColor}`}>{children}</div>}
    </div>
  );
};

export const BranchContainer = React.memo(BranchContainerInner);
