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
      return 'text-blue-400';
    case 'assistant':
      return 'text-green-400';
    case 'system':
      return 'text-purple-400';
    default:
      return 'text-neutral-400';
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
      className={`border border-neutral-700/50 rounded text-[11px] ${
        isHighlighted ? 'bg-yellow-900/30 animate-pulse-once' : 'bg-neutral-800/30'
      }`}
    >
      {/* Collapsed header — always visible */}
      <button
        type="button"
        onClick={onToggleExpand}
        className="w-full flex items-center gap-2 px-2 py-1 text-left hover:bg-neutral-700/30 transition-colors"
      >
        {/* Global index */}
        <span className="text-neutral-500 font-mono tabular-nums shrink-0">
          #{entry.globalIndex}
        </span>

        {/* Type */}
        <span className={`font-medium shrink-0 ${typeColor(entry.type)}`}>{entry.type}</span>

        {/* Subtype badge */}
        {entry.subtype && (
          <span className="text-amber-400 bg-amber-900/30 px-1 rounded text-[9px] shrink-0">
            {entry.subtype}
          </span>
        )}

        {/* Short UUID */}
        {entry.uuid && (
          <span className="text-neutral-500 font-mono shrink-0">{shortUuid(entry.uuid)}</span>
        )}

        {/* Timestamp */}
        {timeStr && <span className="text-neutral-500 shrink-0">{timeStr}</span>}

        {/* Summary */}
        <span className="text-neutral-400 truncate min-w-0">{truncateSummary(entry.summary)}</span>

        {/* Expand indicator */}
        <span className="text-neutral-500 ml-auto shrink-0">{isExpanded ? '▼' : '▶'}</span>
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
                className="text-blue-400 hover:text-blue-300 text-[10px] underline"
              >
                ↑ parent #{entry.parentIndex}
              </button>
            )}
            {entry.logicalParentIndex != null && (
              <button
                type="button"
                onClick={() => onJumpToIndex(entry.logicalParentIndex!)}
                className="text-amber-400 hover:text-amber-300 text-[10px] underline"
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
