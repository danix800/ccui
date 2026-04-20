import React from 'react';

interface DateSeparatorProps {
  label: string;
}

/**
 * Visual divider rendered between messages from different calendar days.
 */
const DateSeparatorInner: React.FC<DateSeparatorProps> = ({ label }) => {
  if (!label) return null;
  return (
    <div className="flex items-center gap-3 py-2 px-4 my-1">
      <div className="flex-1 border-t border-gray-200 dark:border-gray-700" />
      <span className="text-[11px] text-gray-500 dark:text-gray-400 whitespace-nowrap select-none">
        {label}
      </span>
      <div className="flex-1 border-t border-gray-200 dark:border-gray-700" />
    </div>
  );
};

export const DateSeparator = React.memo(DateSeparatorInner);
