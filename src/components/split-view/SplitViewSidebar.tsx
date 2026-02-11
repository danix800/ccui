import React from 'react';
import { useTranslation } from 'react-i18next';

interface SplitViewSidebarProps {
  gridRows?: number;
  onAddRow?: () => void;
  onRemoveRow?: () => void;
}

/**
 * SplitViewSidebar - Right sidebar for split view with row controls
 */
const SplitViewSidebar: React.FC<SplitViewSidebarProps> = ({ gridRows, onAddRow, onRemoveRow }) => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col items-center gap-1 px-0.5 py-1 bg-gray-50 dark:bg-gray-900 border-l border-gray-200 dark:border-gray-700">
      {/* Add row button - always visible */}
      <button
        onClick={onAddRow}
        disabled={(gridRows ?? 1) >= 4}
        className={`flex items-center justify-center w-5 h-5 text-xs rounded transition-colors ${
          (gridRows ?? 1) >= 4
            ? 'text-gray-300 dark:text-gray-600 cursor-not-allowed'
            : 'text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20'
        }`}
        title={t('splitView.addRow', 'Add row')}
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
        </svg>
      </button>
      {/* Remove row button - always visible */}
      <button
        onClick={onRemoveRow}
        disabled={(gridRows ?? 1) <= 1}
        className={`flex items-center justify-center w-5 h-5 text-xs rounded transition-colors ${
          (gridRows ?? 1) <= 1
            ? 'text-gray-300 dark:text-gray-600 cursor-not-allowed'
            : 'text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
        }`}
        title={t('splitView.removeRow', 'Remove row')}
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
        </svg>
      </button>
      <span className="text-xs text-gray-400 dark:text-gray-500 writing-mode-vertical mt-1">
        {gridRows} {gridRows === 1 ? 'row' : 'rows'}
      </span>
    </div>
  );
};

export default SplitViewSidebar;
