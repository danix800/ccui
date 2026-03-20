import React from 'react';
import { useTranslation } from 'react-i18next';

import type { OutlineTreeNode } from '@shared/models/api/messages';

interface SegmentHeaderProps {
  node: OutlineTreeNode;
  isCollapsed: boolean;
  onToggle: () => void;
}

function formatSegmentTime(timestamp?: string): string {
  if (!timestamp) return '';
  try {
    const d = new Date(timestamp);
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    return `${month}-${day} ${hours}:${minutes}`;
  } catch {
    return '';
  }
}

const SegmentHeaderInner: React.FC<SegmentHeaderProps> = ({ node, isCollapsed, onToggle }) => {
  const { t } = useTranslation('chat');
  const meta = node.compactMetadata;
  const time = formatSegmentTime(node.timestamp);
  const segmentIndex = parseInt(node.id.replace('segment-', ''), 10) || 0;

  return (
    <button
      onClick={onToggle}
      className="w-full flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors border-b border-gray-100 dark:border-gray-800 sticky top-0 z-10 bg-white dark:bg-gray-900"
    >
      <span
        className="text-[10px] transition-transform"
        style={{ transform: isCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }}
      >
        ▼
      </span>
      <span>
        {t('outline.segment.title', { index: segmentIndex + 1 })} ({node.content})
      </span>
      {time && (
        <span className="text-[10px] text-gray-400 dark:text-gray-500 font-normal">{time}</span>
      )}
      {meta && (
        <span
          className="ml-auto text-[10px] text-amber-500 dark:text-amber-400"
          title={meta.trigger === 'manual' ? 'Manual compact' : 'Auto compact'}
        >
          {meta.trigger === 'manual' ? '📌' : '⚡'}
        </span>
      )}
    </button>
  );
};

export const SegmentHeader = React.memo(SegmentHeaderInner);
