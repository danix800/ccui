import React, { useCallback } from 'react';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface RawFilterBarProps {
  availableTypes: string[];
  activeTypes: Set<string>;
  onToggleType: (type: string) => void;
  onSelectAll: () => void;
  onClearAll: () => void;
}

// ---------------------------------------------------------------------------
// Color mapping
// ---------------------------------------------------------------------------

function chipColor(type: string): string {
  switch (type) {
    case 'user':
      return 'bg-blue-800/60 text-blue-300 border-blue-600/40';
    case 'assistant':
      return 'bg-green-800/60 text-green-300 border-green-600/40';
    case 'system':
      return 'bg-purple-800/60 text-purple-300 border-purple-600/40';
    case 'compact_boundary':
      return 'bg-amber-800/60 text-amber-300 border-amber-600/40';
    default:
      // metadata types: result, progress, tool_use, etc.
      return 'bg-neutral-700/60 text-neutral-300 border-neutral-500/40';
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const RawFilterBar = React.memo(function RawFilterBar({
  availableTypes,
  activeTypes,
  onToggleType,
  onSelectAll,
  onClearAll,
}: RawFilterBarProps) {
  const allActive = activeTypes.size === availableTypes.length;

  const handleBulkToggle = useCallback(() => {
    if (allActive) {
      onClearAll();
    } else {
      onSelectAll();
    }
  }, [allActive, onClearAll, onSelectAll]);

  return (
    <div className="flex flex-wrap items-center gap-1 py-1">
      {/* Bulk toggle */}
      <button
        type="button"
        onClick={handleBulkToggle}
        className="text-[10px] px-1.5 py-0.5 rounded border border-neutral-500/40 bg-neutral-700/40 text-neutral-300 hover:bg-neutral-600/50 transition-colors"
      >
        {allActive ? 'None' : 'All'}
      </button>

      {/* Per-type chips */}
      {availableTypes.map((type) => {
        const active = activeTypes.has(type);
        return (
          <button
            key={type}
            type="button"
            onClick={() => onToggleType(type)}
            className={`text-[10px] px-1.5 py-0.5 rounded border transition-colors ${chipColor(type)} ${
              active ? 'opacity-100' : 'opacity-40'
            }`}
          >
            {type}
          </button>
        );
      })}
    </div>
  );
});
