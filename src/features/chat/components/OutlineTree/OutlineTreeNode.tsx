import React from 'react';

import { BranchContainer } from '@/features/chat/components/OutlineTree/BranchContainer';
import { CompactDivider } from '@/features/chat/components/OutlineTree/CompactDivider';
import { SegmentHeader } from '@/features/chat/components/OutlineTree/SegmentHeader';

import type {
  OutlineTreeNode as OutlineTreeNodeType,
  OutlineDetail,
} from '@shared/models/api/messages';

interface OutlineTreeNodeProps {
  node: OutlineTreeNodeType;
  collapseState: Map<string, boolean>;
  onToggle: (nodeId: string) => void;
  onNavigate: (messageId: string) => void;
  onSwitchBranch: (path: string[], segmentIndex: number, label?: string) => void;
  activeMessageIds?: Set<string>;
  detail: OutlineDetail;
  /** Accumulated ancestor IDs from root to this node (for building branch paths) */
  ancestorPath?: string[];
  /** Segment index for branch switching context */
  segmentIndex?: number;
  /** Whether this node is inside an active branch (determines click behavior) */
  isInActiveBranch?: boolean;
}

function formatTime(timestamp?: string): string {
  if (!timestamp) return '';
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

/**
 * Collect all node IDs in a subtree (for building branch path).
 */
function collectAllIds(node: OutlineTreeNodeType): string[] {
  const ids: string[] = [];
  function walk(n: OutlineTreeNodeType) {
    // Only collect real message node IDs (not virtual branch/segment containers)
    if (n.type !== 'branch' && n.type !== 'segment' && n.type !== 'fork_point') {
      ids.push(n.id);
    }
    for (const child of n.children) walk(child);
  }
  walk(node);
  return ids;
}

const OutlineTreeNodeInner: React.FC<OutlineTreeNodeProps> = ({
  node,
  collapseState,
  onToggle,
  onNavigate,
  onSwitchBranch,
  activeMessageIds,
  detail,
  ancestorPath = [],
  segmentIndex = 0,
  isInActiveBranch = true,
}) => {
  const isCollapsed = collapseState.get(node.id) ?? node.isCollapsed ?? false;

  // Segment node — reset path context per segment
  if (node.type === 'segment') {
    const segIdx = parseInt(node.id.replace('segment-', ''), 10) || 0;
    return (
      <div>
        <SegmentHeader node={node} isCollapsed={isCollapsed} onToggle={() => onToggle(node.id)} />
        {!isCollapsed &&
          (node.children.length > 0 ? (
            <div className="ml-3">
              {node.children.map((child) => (
                <OutlineTreeNodeInner
                  key={child.id}
                  node={child}
                  collapseState={collapseState}
                  onToggle={onToggle}
                  onNavigate={onNavigate}
                  onSwitchBranch={onSwitchBranch}
                  activeMessageIds={activeMessageIds}
                  detail={detail}
                  ancestorPath={[]}
                  segmentIndex={segIdx}
                  isInActiveBranch={true}
                />
              ))}
            </div>
          ) : (
            <div className="px-4 py-2 text-[10px] text-gray-400 dark:text-gray-500 italic">
              No displayable messages
            </div>
          ))}
      </div>
    );
  }

  // Branch container — propagate active status to children
  if (node.type === 'branch') {
    const branchIsActive = node.isActiveBranch ?? false;
    return (
      <BranchContainer
        node={node}
        isCollapsed={isCollapsed}
        onToggle={() => onToggle(node.id)}
        onSwitchBranch={onSwitchBranch}
        ancestorPath={ancestorPath}
        segmentIndex={segmentIndex}
      >
        {node.children.map((child) => (
          <OutlineTreeNodeInner
            key={child.id}
            node={child}
            collapseState={collapseState}
            onToggle={onToggle}
            onNavigate={onNavigate}
            onSwitchBranch={onSwitchBranch}
            activeMessageIds={activeMessageIds}
            detail={detail}
            ancestorPath={ancestorPath}
            segmentIndex={segmentIndex}
            isInActiveBranch={branchIsActive}
          />
        ))}
      </BranchContainer>
    );
  }

  // Compact boundary divider — render children after divider
  if (node.type === 'compact_boundary' || node.type === 'compact_summary') {
    return (
      <div>
        <CompactDivider node={node} />
        {node.children.map((child) => (
          <OutlineTreeNodeInner
            key={child.id}
            node={child}
            collapseState={collapseState}
            onToggle={onToggle}
            onNavigate={onNavigate}
            onSwitchBranch={onSwitchBranch}
            activeMessageIds={activeMessageIds}
            detail={detail}
            ancestorPath={ancestorPath}
            segmentIndex={segmentIndex}
            isInActiveBranch={isInActiveBranch}
          />
        ))}
      </div>
    );
  }

  // Regular message node (user/assistant/system)
  const isActive = activeMessageIds?.has(node.id) ?? false;
  const hasFork = node.forkType != null;
  const isParallelFork = node.forkType === 'parallel_tools' || node.forkType === 'multi_turn';
  const currentPath = [...ancestorPath, node.id];

  // For parallel_tools: flatten — skip branch wrappers, render all children linearly
  let linearChildren = node.children;
  if (isParallelFork) {
    linearChildren = node.children.flatMap((child) =>
      child.type === 'branch' ? child.children : [child]
    );
  }

  // Click handler: navigate (scroll) for active branch, switch branch for abandoned
  const handleClick = () => {
    if (isInActiveBranch) {
      onNavigate(node.id);
    } else {
      // Build full path: ancestors + this node + all descendants
      const descendantIds = collectAllIds(node);
      // ancestorPath already has parent IDs, descendantIds includes this node
      const fullPath = [...ancestorPath, ...descendantIds];
      onSwitchBranch(fullPath, segmentIndex);
    }
  };

  return (
    <div>
      <button
        data-entry-id={node.id}
        onClick={handleClick}
        className={`w-full text-left px-3 py-1 border-b transition-colors ${
          isActive
            ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-100 dark:border-blue-900/50'
            : 'hover:bg-gray-100 dark:hover:bg-gray-800 border-gray-100 dark:border-gray-800'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <span
            className={`text-xs font-medium flex-shrink-0 ${
              node.role === 'user'
                ? 'text-blue-600 dark:text-blue-400'
                : node.role === 'assistant'
                  ? 'text-green-600 dark:text-green-400'
                  : 'text-gray-500 dark:text-gray-400'
            }`}
          >
            {node.role === 'user' ? 'U' : node.role === 'assistant' ? 'A' : 'S'}
          </span>
          {node.messageType === 'tool_use' && (
            <span className="text-[10px] px-1 py-0 rounded bg-purple-100 dark:bg-purple-900 text-purple-700 dark:text-purple-300 flex-shrink-0">
              {node.toolName || 'tool'}
            </span>
          )}
          {node.messageType === 'thinking' && (
            <span className="text-[10px] px-1 py-0 rounded bg-yellow-100 dark:bg-yellow-900 text-yellow-700 dark:text-yellow-300 flex-shrink-0">
              thinking
            </span>
          )}
          {hasFork && !isParallelFork && (
            <span className="text-[10px] px-1 py-0 rounded bg-orange-100 dark:bg-orange-900 text-orange-700 dark:text-orange-300 flex-shrink-0">
              fork
            </span>
          )}
          {node.content && (
            <span className="text-xs text-gray-500 dark:text-gray-400 truncate min-w-0">
              {node.content}
            </span>
          )}
          <span className="text-[10px] text-gray-400 ml-auto flex-shrink-0">
            {formatTime(node.timestamp)}
          </span>
        </div>
      </button>
      {/* Render children — parallel/multi_turn forks flattened */}
      {linearChildren.map((child) => (
        <OutlineTreeNodeInner
          key={child.id}
          node={child}
          collapseState={collapseState}
          onToggle={onToggle}
          onNavigate={onNavigate}
          onSwitchBranch={onSwitchBranch}
          activeMessageIds={activeMessageIds}
          detail={detail}
          ancestorPath={currentPath}
          segmentIndex={segmentIndex}
          isInActiveBranch={isInActiveBranch}
        />
      ))}
    </div>
  );
};

export const OutlineTreeNode = React.memo(OutlineTreeNodeInner);
