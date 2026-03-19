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
}

function formatTime(timestamp?: string): string {
  if (!timestamp) return '';
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

const OutlineTreeNodeInner: React.FC<OutlineTreeNodeProps> = ({
  node,
  collapseState,
  onToggle,
  onNavigate,
  onSwitchBranch,
  activeMessageIds,
  detail,
}) => {
  const isCollapsed = collapseState.get(node.id) ?? node.isCollapsed ?? false;

  // Segment node
  if (node.type === 'segment') {
    return (
      <div>
        <SegmentHeader node={node} isCollapsed={isCollapsed} onToggle={() => onToggle(node.id)} />
        {!isCollapsed &&
          (node.children.length > 0 ? (
            node.children.map((child) => (
              <OutlineTreeNodeInner
                key={child.id}
                node={child}
                collapseState={collapseState}
                onToggle={onToggle}
                onNavigate={onNavigate}
                onSwitchBranch={onSwitchBranch}
                activeMessageIds={activeMessageIds}
                detail={detail}
              />
            ))
          ) : (
            <div className="px-4 py-2 text-[10px] text-gray-400 dark:text-gray-500 italic">
              No displayable messages
            </div>
          ))}
      </div>
    );
  }

  // Branch container
  if (node.type === 'branch') {
    return (
      <BranchContainer node={node} isCollapsed={isCollapsed} onToggle={() => onToggle(node.id)}>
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
          />
        ))}
      </BranchContainer>
    );
  }

  // Compact boundary divider
  if (node.type === 'compact_boundary' || node.type === 'compact_summary') {
    return <CompactDivider node={node} />;
  }

  // Regular message node (user/assistant/system)
  const isActive = activeMessageIds?.has(node.id) ?? false;
  const hasFork = node.forkType != null;

  return (
    <div>
      <button
        data-entry-id={node.id}
        onClick={() => onNavigate(node.id)}
        className={`w-full text-left px-3 py-1.5 border-b transition-colors ${
          isActive
            ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-100 dark:border-blue-900/50'
            : 'hover:bg-gray-100 dark:hover:bg-gray-800 border-gray-100 dark:border-gray-800'
        }`}
        style={{ paddingLeft: `${Math.max(12, node.depth * 8 + 12)}px` }}
      >
        <div className="flex items-center gap-1.5 mb-0.5">
          <span
            className={`text-xs font-medium ${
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
            <span className="text-[10px] px-1 py-0 rounded bg-purple-100 dark:bg-purple-900 text-purple-700 dark:text-purple-300">
              {node.toolName || 'tool'}
            </span>
          )}
          {node.messageType === 'thinking' && (
            <span className="text-[10px] px-1 py-0 rounded bg-yellow-100 dark:bg-yellow-900 text-yellow-700 dark:text-yellow-300">
              thinking
            </span>
          )}
          {hasFork && (
            <span className="text-[10px] px-1 py-0 rounded bg-orange-100 dark:bg-orange-900 text-orange-700 dark:text-orange-300">
              fork
            </span>
          )}
          <span className="text-[10px] text-gray-400 ml-auto">{formatTime(node.timestamp)}</span>
        </div>
        {node.content && (
          <div className="text-xs text-gray-600 dark:text-gray-400 line-clamp-2">
            {node.content}
          </div>
        )}
      </button>
      {/* Render children (linear chain or fork branches) */}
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
        />
      ))}
    </div>
  );
};

export const OutlineTreeNode = React.memo(OutlineTreeNodeInner);
