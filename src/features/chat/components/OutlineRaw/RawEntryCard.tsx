import React, { useCallback, useMemo } from 'react';

import { RawJsonViewer } from '@/features/chat/components/OutlineRaw/RawJsonViewer';

import type { RawOutlineEntry } from '@shared/models/api/messages';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface RawEntryCardProps {
  entry: RawOutlineEntry;
  isExpanded: boolean;
  isHighlighted: boolean;
  onToggleExpand: () => void;
  onJumpToIndex: (globalIndex: number) => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function typeColor(type: string): string {
  switch (type) {
    case 'user':
      return 'text-blue-600 dark:text-blue-400';
    case 'assistant':
      return 'text-green-600 dark:text-green-400';
    case 'system':
      return 'text-purple-600 dark:text-purple-400';
    case 'last-prompt':
      return 'text-rose-600 dark:text-rose-400';
    case 'progress':
      return 'text-cyan-600 dark:text-cyan-400';
    case 'queue-operation':
      return 'text-orange-600 dark:text-orange-400';
    case 'file-history-snapshot':
      return 'text-teal-600 dark:text-teal-400';
    default:
      return 'text-gray-500 dark:text-gray-400';
  }
}

function typeAbbrev(type: string): string {
  switch (type) {
    case 'user':
      return 'U';
    case 'assistant':
      return 'A';
    case 'system':
      return 'S';
    case 'last-prompt':
      return 'L';
    case 'progress':
      return 'P';
    case 'queue-operation':
      return 'Q';
    case 'file-history-snapshot':
      return 'F';
    default:
      return type.charAt(0).toUpperCase();
  }
}

function shortUuid(uuid: string | undefined | null): string {
  if (!uuid) return '';
  return uuid.slice(0, 8);
}

function formatTime(timestamp: string | undefined): string {
  if (!timestamp) return '';
  try {
    const d = new Date(timestamp);
    return d.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return '';
  }
}

function truncateSummary(summary: string, maxLen = 60): string {
  if (summary.length <= maxLen) return summary;
  return summary.slice(0, maxLen) + '…';
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const RawEntryCard = React.memo(function RawEntryCard({
  entry,
  isExpanded,
  isHighlighted,
  onToggleExpand,
  onJumpToIndex,
}: RawEntryCardProps) {
  const timeStr = useMemo(() => formatTime(entry.timestamp), [entry.timestamp]);

  const handleUuidClick = useCallback(
    (uuid: string) => {
      // If the clicked uuid matches parentUuid or logicalParentUuid, jump to parent
      if (uuid === entry.parentUuid && entry.parentIndex != null) {
        onJumpToIndex(entry.parentIndex);
      } else if (uuid === entry.logicalParentUuid && entry.logicalParentIndex != null) {
        onJumpToIndex(entry.logicalParentIndex);
      }
    },
    [
      entry.parentUuid,
      entry.parentIndex,
      entry.logicalParentUuid,
      entry.logicalParentIndex,
      onJumpToIndex,
    ]
  );

  return (
    <div
      data-raw-index={entry.globalIndex}
      className={`border rounded text-[11px] ${
        isHighlighted
          ? 'bg-yellow-100/60 dark:bg-yellow-500/15 border-yellow-300 dark:border-yellow-500/40 animate-pulse-once'
          : 'bg-gray-50 dark:bg-gray-800/30 border-gray-200 dark:border-gray-700/50'
      }`}
    >
      {/* Collapsed header — always visible */}
      <button
        type="button"
        onClick={onToggleExpand}
        className="w-full flex items-center gap-2 px-2 py-1 text-left hover:bg-gray-100 dark:hover:bg-gray-700/30 transition-colors"
      >
        {/* Global index */}
        <span className="text-gray-400 dark:text-gray-500 font-mono tabular-nums shrink-0">
          #{entry.globalIndex}
        </span>

        {/* Type */}
        <span className={`font-medium shrink-0 ${typeColor(entry.type)}`} title={entry.type}>
          {typeAbbrev(entry.type)}
        </span>

        {/* Subtype badge */}
        {entry.subtype && (
          <span className="text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-900/30 px-1 rounded text-[9px] shrink-0">
            {entry.subtype}
          </span>
        )}

        {/* Fork badge — only shown for rewind forks (true conversation branches) */}
        {entry.forkType === 'rewind' && (
          <span
            className="text-orange-700 dark:text-orange-300 bg-orange-100 dark:bg-orange-900/30 px-1 rounded text-[9px] shrink-0"
            title={`${entry.childCount} branches — rewind fork`}
          >
            fork
          </span>
        )}

        {/* Short UUID */}
        {entry.uuid && (
          <span className="text-gray-400 dark:text-gray-500 font-mono shrink-0">
            {shortUuid(entry.uuid)}
          </span>
        )}

        {/* Timestamp */}
        {timeStr && <span className="text-gray-400 dark:text-gray-500 shrink-0">{timeStr}</span>}

        {/* Summary */}
        <span className="text-gray-500 dark:text-gray-400 truncate min-w-0">
          {truncateSummary(entry.summary)}
        </span>

        {/* Expand indicator */}
        <span className="text-gray-400 dark:text-gray-500 ml-auto shrink-0">
          {isExpanded ? '▼' : '▶'}
        </span>
      </button>

      {/* Expanded body */}
      {isExpanded && (
        <div className="px-2 pb-2 space-y-1">
          {/* Parent jump links */}
          <div className="flex gap-3">
            {entry.parentIndex != null && (
              <button
                type="button"
                onClick={() => onJumpToIndex(entry.parentIndex!)}
                className="text-blue-600 dark:text-blue-400 hover:text-blue-500 dark:hover:text-blue-300 text-[10px] underline"
              >
                ↑ parent #{entry.parentIndex}
              </button>
            )}
            {entry.logicalParentIndex != null && (
              <button
                type="button"
                onClick={() => onJumpToIndex(entry.logicalParentIndex!)}
                className="text-amber-600 dark:text-amber-400 hover:text-amber-500 dark:hover:text-amber-300 text-[10px] underline"
              >
                ↑ logicalParent #{entry.logicalParentIndex}
              </button>
            )}
          </div>

          {/* Raw JSON */}
          <RawJsonViewer data={entry.raw} onUuidClick={handleUuidClick} />
        </div>
      )}
    </div>
  );
});
