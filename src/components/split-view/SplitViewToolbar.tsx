import React from 'react';
import { useTranslation } from 'react-i18next';

interface SplitViewToolbarProps {
  gridColumns?: number;
  gridRows?: number;
  onAddColumn?: () => void;
  onAddRow?: () => void;
  onExitSplitView?: () => void;
  onRemoveColumn?: () => void;
  onRemoveRow?: () => void;
}

/**
 * SplitViewToolbar - Top toolbar for split view with row/column controls
 */
const SplitViewToolbar: React.FC<SplitViewToolbarProps> = ({
  gridRows,
  gridColumns,
  onAddColumn,
  onRemoveColumn,
  onAddRow: _onAddRow,
  onRemoveRow: _onRemoveRow,
  onExitSplitView,
}) => {
  const { t } = useTranslation();

  return (
    <>
      {/* Top Toolbar - Column controls */}
      <div className="flex items-center justify-between px-2 py-0.5 bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {gridRows}×{gridColumns}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <span className="text-xs text-gray-400 dark:text-gray-500 min-w-[2.5rem] text-center">
            {gridColumns} {gridColumns === 1 ? 'col' : 'cols'}
          </span>
          {/* Remove column button - always visible */}
          <button
            onClick={onRemoveColumn}
            disabled={(gridColumns ?? 1) <= 1}
            className={`flex items-center justify-center w-5 h-5 text-xs rounded transition-colors ${
              (gridColumns ?? 1) <= 1
                ? 'text-gray-300 dark:text-gray-600 cursor-not-allowed'
                : 'text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}
            title={t('splitView.removeColumn', 'Remove column')}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
            </svg>
          </button>
          {/* Add column button - always visible */}
          <button
            onClick={onAddColumn}
            disabled={(gridColumns ?? 1) >= 4}
            className={`flex items-center justify-center w-5 h-5 text-xs rounded transition-colors ${
              (gridColumns ?? 1) >= 4
                ? 'text-gray-300 dark:text-gray-600 cursor-not-allowed'
                : 'text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20'
            }`}
            title={t('splitView.addColumn', 'Add column')}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 4v16m8-8H4"
              />
            </svg>
          </button>
          {/* Separator */}
          <div className="w-px h-4 bg-gray-300 dark:bg-gray-600 mx-1" />
          {/* Exit split mode button */}
          <button
            onClick={onExitSplitView}
            className="flex items-center justify-center w-5 h-5 text-xs rounded transition-colors text-gray-500 dark:text-gray-400 hover:bg-red-100 dark:hover:bg-red-900/30 hover:text-red-600 dark:hover:text-red-400"
            title={t('splitView.disable', 'Exit split view')}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
      </div>

      {/* Right Sidebar - Row controls (rendered separately in main component) */}
    </>
  );
};

export default SplitViewToolbar;
