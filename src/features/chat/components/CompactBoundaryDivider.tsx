import React from 'react';

interface CompactBoundaryDividerProps {
  trigger?: 'manual' | 'auto';
  preTokens?: number;
}

/**
 * Visual divider rendered in the message panel at compact boundary positions.
 * Separates messages from different segments after a conversation compact.
 */
const CompactBoundaryDividerInner: React.FC<CompactBoundaryDividerProps> = ({
  trigger,
  preTokens,
}) => {
  return (
    <div className="flex items-center gap-3 py-2 px-4 my-1">
      <div className="flex-1 border-t border-dashed border-amber-300 dark:border-amber-700" />
      <span className="text-[11px] text-amber-600 dark:text-amber-400 whitespace-nowrap select-none">
        compact{trigger === 'manual' ? ' (manual)' : ''}
        {preTokens ? ` · ${Math.round(preTokens / 1000)}k tokens` : ''}
      </span>
      <div className="flex-1 border-t border-dashed border-amber-300 dark:border-amber-700" />
    </div>
  );
};

export const CompactBoundaryDivider = React.memo(CompactBoundaryDividerInner);
