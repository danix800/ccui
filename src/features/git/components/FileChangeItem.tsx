import { ChevronRight, Trash2 } from 'lucide-react';
import React from 'react';

import DiffViewer from '@/features/git/components/DiffViewer';

interface ConfirmActionPayload {
  type: string;
  file?: string;
  message: string;
}

interface FileChangeItemProps {
  diff?: string;
  filePath?: string;
  isExpanded?: boolean;
  isMobile?: boolean;
  isSelected?: boolean;
  onConfirmAction?: (payload: ConfirmActionPayload) => void;
  onFileOpen?: (filePath: string) => void;
  onToggleExpanded?: (filePath: string) => void;
  onToggleSelected?: (filePath: string) => void;
  onWrapToggle?: (wrap: boolean) => void;
  status?: string;
  wrapText?: boolean;
}

/**
 * Utility function to get status label
 */
const getStatusLabel = (status: string | undefined): string => {
  switch (status) {
    case 'M':
      return 'Modified';
    case 'A':
      return 'Added';
    case 'D':
      return 'Deleted';
    case 'U':
      return 'Untracked';
    default:
      return status ?? '';
  }
};

/**
 * FileChangeItem Component
 * Displays a single file change with diff view and actions
 */
const FileChangeItem: React.FC<FileChangeItemProps> = ({
  filePath,
  status,
  isExpanded,
  isSelected,
  diff,
  isMobile,
  wrapText,
  onToggleExpanded,
  onToggleSelected,
  onFileOpen,
  onConfirmAction,
  onWrapToggle,
}) => {
  const handleDiscardClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onConfirmAction?.({
      type: 'discard',
      file: filePath,
      message: `Discard all changes to "${filePath}"? This action cannot be undone.`,
    });
  };

  const handleDeleteClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onConfirmAction?.({
      type: 'delete',
      file: filePath,
      message: `Delete untracked file "${filePath}"? This action cannot be undone.`,
    });
  };

  const handleFileClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (filePath) {
      onFileOpen?.(filePath);
    }
  };

  const handleExpandClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (filePath) {
      onToggleExpanded?.(filePath);
    }
  };

  const handleCheckboxClick = (e: React.MouseEvent) => {
    e.stopPropagation();
  };

  const handleWrapToggleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onWrapToggle?.(!wrapText);
  };

  const handleCheckboxChange = () => {
    if (filePath) {
      onToggleSelected?.(filePath);
    }
  };

  return (
    <div className="border-b border-gray-200 dark:border-gray-700 last:border-0">
      <div
        className={`flex items-center hover:bg-gray-50 dark:hover:bg-gray-800 ${isMobile ? 'px-2 py-1.5' : 'px-3 py-2'}`}
      >
        <input
          type="checkbox"
          checked={isSelected}
          onChange={handleCheckboxChange}
          onClick={handleCheckboxClick}
          className={`rounded border-gray-300 dark:border-gray-600 text-blue-600 dark:text-blue-500 focus:ring-blue-500 dark:focus:ring-blue-400 dark:bg-gray-800 dark:checked:bg-blue-600 ${isMobile ? 'mr-1.5' : 'mr-2'}`}
        />
        <div className="flex items-center flex-1">
          <div
            className={`p-0.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded cursor-pointer ${isMobile ? 'mr-1' : 'mr-2'}`}
            onClick={handleExpandClick}
          >
            <ChevronRight
              className={`w-3 h-3 transition-transform duration-200 ease-in-out ${isExpanded ? 'rotate-90' : 'rotate-0'}`}
            />
          </div>
          <span
            className={`flex-1 truncate ${isMobile ? 'text-xs' : 'text-sm'} cursor-pointer hover:text-blue-600 dark:hover:text-blue-400 hover:underline`}
            onClick={handleFileClick}
            title="Click to open file"
          >
            {filePath}
          </span>
          <div className="flex items-center gap-1">
            {(status === 'M' || status === 'D') && (
              <button
                onClick={handleDiscardClick}
                className={`${isMobile ? 'px-2 py-1 text-xs' : 'p-1'} hover:bg-red-100 dark:hover:bg-red-900 rounded text-red-600 dark:text-red-400 font-medium flex items-center gap-1`}
                title="Discard changes"
              >
                <Trash2 className={`${isMobile ? 'w-3 h-3' : 'w-3 h-3'}`} />
                {isMobile && <span>Discard</span>}
              </button>
            )}
            {status === 'U' && (
              <button
                onClick={handleDeleteClick}
                className={`${isMobile ? 'px-2 py-1 text-xs' : 'p-1'} hover:bg-red-100 dark:hover:bg-red-900 rounded text-red-600 dark:text-red-400 font-medium flex items-center gap-1`}
                title="Delete untracked file"
              >
                <Trash2 className={`${isMobile ? 'w-3 h-3' : 'w-3 h-3'}`} />
                {isMobile && <span>Delete</span>}
              </button>
            )}
            <span
              className={`inline-flex items-center justify-center w-5 h-5 rounded text-xs font-bold border ${
                status === 'M'
                  ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900 dark:text-yellow-300 border-yellow-200 dark:border-yellow-800'
                  : status === 'A'
                    ? 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300 border-green-200 dark:border-green-800'
                    : status === 'D'
                      ? 'bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300 border-red-200 dark:border-red-800'
                      : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300 border-gray-300 dark:border-gray-600'
              }`}
              title={getStatusLabel(status)}
            >
              {status}
            </span>
          </div>
        </div>
      </div>
      <div
        className={`bg-gray-50 dark:bg-gray-900 transition-all duration-400 ease-in-out overflow-hidden ${
          isExpanded && diff
            ? 'max-h-[600px] opacity-100 translate-y-0'
            : 'max-h-0 opacity-0 -translate-y-1'
        }`}
      >
        {/* Operation header */}
        <div className="flex items-center justify-between p-2 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center justify-center w-5 h-5 rounded text-xs font-bold border ${
                status === 'M'
                  ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900 dark:text-yellow-300 border-yellow-200 dark:border-yellow-800'
                  : status === 'A'
                    ? 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300 border-green-200 dark:border-green-800'
                    : status === 'D'
                      ? 'bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300 border-red-200 dark:border-red-800'
                      : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300 border-gray-300 dark:border-gray-600'
              }`}
            >
              {status}
            </span>
            <span className="text-sm font-medium text-gray-900 dark:text-white">
              {getStatusLabel(status)}
            </span>
          </div>
          {isMobile && (
            <button
              onClick={handleWrapToggleClick}
              className="text-xs text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
              title={wrapText ? 'Switch to horizontal scroll' : 'Switch to text wrap'}
            >
              {wrapText ? '↔️ Scroll' : '↩️ Wrap'}
            </button>
          )}
        </div>
        <div className="max-h-96 overflow-y-auto">
          {diff && (
            <DiffViewer diff={diff} fileName={filePath} isMobile={isMobile} wrapText={wrapText} />
          )}
        </div>
      </div>
    </div>
  );
};

export default FileChangeItem;
