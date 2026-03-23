import React from 'react';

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

function typeAbbrev(type: string): string {
  switch (type) {
    case 'user':
      return 'U';
    case 'assistant':
      return 'A';
    case 'system':
      return 'S';
    case 'compact_boundary':
      return 'C';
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

function chipColor(type: string, active: boolean): string {
  const opacity = active ? 'opacity-100' : 'opacity-40';

  switch (type) {
    case 'user':
      return `bg-blue-100 dark:bg-blue-800/60 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-600/40 ${opacity}`;
    case 'assistant':
      return `bg-green-100 dark:bg-green-800/60 text-green-700 dark:text-green-300 border-green-300 dark:border-green-600/40 ${opacity}`;
    case 'system':
      return `bg-purple-100 dark:bg-purple-800/60 text-purple-700 dark:text-purple-300 border-purple-300 dark:border-purple-600/40 ${opacity}`;
    case 'compact_boundary':
      return `bg-amber-100 dark:bg-amber-800/60 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-600/40 ${opacity}`;
    case 'last-prompt':
      return `bg-rose-100 dark:bg-rose-800/60 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-600/40 ${opacity}`;
    case 'progress':
      return `bg-cyan-100 dark:bg-cyan-800/60 text-cyan-700 dark:text-cyan-300 border-cyan-300 dark:border-cyan-600/40 ${opacity}`;
    case 'queue-operation':
      return `bg-orange-100 dark:bg-orange-800/60 text-orange-700 dark:text-orange-300 border-orange-300 dark:border-orange-600/40 ${opacity}`;
    case 'file-history-snapshot':
      return `bg-teal-100 dark:bg-teal-800/60 text-teal-700 dark:text-teal-300 border-teal-300 dark:border-teal-600/40 ${opacity}`;
    default:
      return `bg-gray-100 dark:bg-gray-700/60 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-500/40 ${opacity}`;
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
  const noneActive = activeTypes.size === 0;

  return (
    <div className="flex flex-wrap items-center gap-1 py-1">
      {/* Per-type chips */}
      {availableTypes.map((type) => {
        const active = activeTypes.has(type);
        return (
          <button
            key={type}
            type="button"
            onClick={() => onToggleType(type)}
            title={type}
            className={`text-[10px] px-1.5 py-0.5 rounded border transition-colors font-medium ${chipColor(type, active)}`}
          >
            {typeAbbrev(type)}
          </button>
        );
      })}

      {/* Select-all / Clear-all — right side */}
      <div className="flex ml-auto rounded border border-gray-300 dark:border-gray-600 overflow-hidden">
        <button
          type="button"
          onClick={onSelectAll}
          disabled={allActive}
          className={`text-[10px] px-1 py-0.5 transition-colors ${
            allActive
              ? 'text-gray-300 dark:text-gray-600 cursor-default'
              : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
          }`}
          title="Select all"
        >
          ✓
        </button>
        <button
          type="button"
          onClick={onClearAll}
          disabled={noneActive}
          className={`text-[10px] px-1 py-0.5 border-l border-gray-300 dark:border-gray-600 transition-colors ${
            noneActive
              ? 'text-gray-300 dark:text-gray-600 cursor-default'
              : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
          }`}
          title="Clear all"
        >
          ✕
        </button>
      </div>
    </div>
  );
});
