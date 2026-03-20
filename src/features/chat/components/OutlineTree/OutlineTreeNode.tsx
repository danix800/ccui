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
  ancestorPath?: string[];
  segmentIndex?: number;
  isInActiveBranch?: boolean;
  /** Map of branch node ID → hierarchical label (e.g., "1", "2.1") */
  branchLabels?: Map<string, string>;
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
  branchLabels,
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
            <div className="ml-4 border-l-2 border-gray-200 dark:border-gray-700">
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
                  branchLabels={branchLabels}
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
        hierarchicalLabel={branchLabels?.get(node.id)}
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
            branchLabels={branchLabels}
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
            branchLabels={branchLabels}
          />
        ))}
      </div>
    );
  }

  // Regular message node (user/assistant/system)
  // Flatten linear chains to avoid deep recursion (500+ depth causes stack overflow)
  const chainNodes: {
    node: OutlineTreeNodeType;
    path: string[];
    isParallel: boolean;
    hasFork: boolean;
  }[] = [];

  let current: OutlineTreeNodeType | null = node;
  let runningPath = [...ancestorPath];

  while (current) {
    const isParallel =
      current.forkType === 'parallel_tools' ||
      current.forkType === 'multi_turn' ||
      current.forkType === 'background_task';
    chainNodes.push({
      node: current,
      path: [...runningPath, current.id],
      isParallel,
      hasFork: current.forkType != null,
    });
    runningPath = [...runningPath, current.id];

    // Resolve effective children (flatten parallel branches)
    let effectiveChildren: OutlineTreeNodeType[] = current.children;
    if (isParallel) {
      effectiveChildren = current.children.flatMap((child) =>
        child.type === 'branch' ? child.children : [child]
      );
    }

    // Continue chain if single child that is a regular message node
    if (
      effectiveChildren.length === 1 &&
      effectiveChildren[0].type !== 'branch' &&
      effectiveChildren[0].type !== 'segment' &&
      effectiveChildren[0].type !== 'compact_boundary' &&
      effectiveChildren[0].type !== 'compact_summary'
    ) {
      current = effectiveChildren[0];
    } else {
      // Fork, leaf, or structure node — stop the chain
      current = null;
    }
  }

  // The last node in the chain may have children that need recursive rendering
  const lastEntry = chainNodes[chainNodes.length - 1];
  let tailChildren = lastEntry.node.children;
  if (lastEntry.isParallel) {
    tailChildren = lastEntry.node.children.flatMap((child) =>
      child.type === 'branch' ? child.children : [child]
    );
  }
  // Filter out the single child we already consumed into the chain
  const tailToRender =
    tailChildren.length === 1 &&
    chainNodes.length > 1 &&
    tailChildren[0].id === chainNodes[chainNodes.length - 1].node.id
      ? []
      : tailChildren.length <= 1
        ? []
        : tailChildren;

  // Click handler factory
  const makeClickHandler = (n: OutlineTreeNodeType, path: string[]) => () => {
    if (isInActiveBranch) {
      onNavigate(n.id);
    } else {
      const descendantIds = collectAllIds(n);
      const fullPath = [...path.slice(0, -1), ...descendantIds];
      onSwitchBranch(fullPath, segmentIndex);
    }
  };

  return (
    <div>
      {chainNodes.map(({ node: n, path, isParallel, hasFork: nHasFork }, idx) => {
        // Hide tool_result entries (U after tool_use) — they're just return values
        if (n.messageType === 'tool_result') return null;

        // System/progress entries → thin separator line (deduplicate consecutive)
        if (n.type === 'system' && n.role !== 'user' && n.role !== 'assistant') {
          // Skip if previous visible node was also a system separator
          const prevVisible = chainNodes
            .slice(0, idx)
            .reverse()
            .find((c) => c.node.messageType !== 'tool_result');
          if (
            prevVisible &&
            prevVisible.node.type === 'system' &&
            prevVisible.node.role !== 'user' &&
            prevVisible.node.role !== 'assistant'
          ) {
            return null;
          }
          return (
            <div
              key={n.id}
              className="border-t border-b border-dashed border-blue-300 dark:border-blue-900"
            />
          );
        }

        // Hide empty assistant entries (no content, no tool badge, no thinking)
        if (n.role === 'assistant' && !n.content && !n.toolName && n.messageType === 'text') {
          return null;
        }

        const nIsActive = activeMessageIds?.has(n.id) ?? false;
        return (
          <button
            key={n.id}
            data-entry-id={n.id}
            onClick={makeClickHandler(n, path)}
            className={`w-full text-left px-3 py-1 border-b transition-colors ${
              nIsActive
                ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-100 dark:border-blue-900/50'
                : 'hover:bg-gray-100 dark:hover:bg-gray-800 border-gray-100 dark:border-gray-800'
            }`}
          >
            <div className="flex items-center gap-1.5">
              <span
                className={`text-xs font-medium flex-shrink-0 ${
                  n.role === 'user'
                    ? 'text-blue-600 dark:text-blue-400'
                    : n.role === 'assistant'
                      ? 'text-green-600 dark:text-green-400'
                      : 'text-gray-500 dark:text-gray-400'
                }`}
              >
                {n.role === 'user' ? 'U' : 'A'}
              </span>
              {n.messageType === 'tool_use' && (
                <span className="text-[10px] px-1 py-0 rounded bg-purple-100 dark:bg-purple-900 text-purple-700 dark:text-purple-300 flex-shrink-0">
                  {n.toolName || 'tool'}
                </span>
              )}
              {n.messageType === 'thinking' && (
                <span className="text-[10px] px-1 py-0 rounded bg-yellow-100 dark:bg-yellow-900 text-yellow-700 dark:text-yellow-300 flex-shrink-0">
                  thinking
                </span>
              )}
              {nHasFork && !isParallel && (
                <span className="text-[10px] px-1 py-0 rounded bg-orange-100 dark:bg-orange-900 text-orange-700 dark:text-orange-300 flex-shrink-0">
                  fork
                </span>
              )}
              {n.content && (
                <span className="text-xs text-gray-500 dark:text-gray-400 truncate min-w-0">
                  {n.content}
                </span>
              )}
              <span className="text-[10px] text-gray-400 ml-auto flex-shrink-0">
                {formatTime(n.timestamp)}
              </span>
            </div>
          </button>
        );
      })}
      {/* Render fork children (multiple children) — only recurse here */}
      {tailToRender.map((child) => (
        <OutlineTreeNodeInner
          key={child.id}
          node={child}
          collapseState={collapseState}
          onToggle={onToggle}
          onNavigate={onNavigate}
          onSwitchBranch={onSwitchBranch}
          activeMessageIds={activeMessageIds}
          detail={detail}
          ancestorPath={lastEntry.path}
          segmentIndex={segmentIndex}
          isInActiveBranch={isInActiveBranch}
          branchLabels={branchLabels}
        />
      ))}
    </div>
  );
};

export const OutlineTreeNode = React.memo(OutlineTreeNodeInner);
