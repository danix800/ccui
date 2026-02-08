import React from 'react';

interface GitFileSelectionControlsProps {
  expandedFiles?: any[];
  gitStatus?: any[];
  isMobile?: boolean;
  onDeselectAll?: () => void;
  onSelectAll?: () => void;
  selectedFiles?: any[];
}

const GitFileSelectionControls: React.FC<GitFileSelectionControlsProps> = ({ 
  gitStatus,
  selectedFiles,
  isMobile,
  expandedFiles,
  onSelectAll,
  onDeselectAll
 }) => {
  if (!gitStatus || gitStatus.error) return null;

  const totalFiles = (gitStatus?.modified?.length || 0) +
                     (gitStatus?.added?.length || 0) +
                     (gitStatus?.deleted?.length || 0) +
                     (gitStatus?.untracked?.length || 0);

  return (
    <div className={`border-b border-gray-200 dark:border-gray-700 flex items-center justify-between transition-all duration-300 ease-in-out ${isMobile ? 'px-3 py-1.5' : 'px-4 py-2'} ${
      expandedFiles.size === 0
        ? 'max-h-16 opacity-100 translate-y-0'
        : 'max-h-0 opacity-0 -translate-y-2 overflow-hidden'
    }`}>
      <span className={`text-gray-600 dark:text-gray-400 ${isMobile ? 'text-xs' : 'text-xs'}`}>
        {selectedFiles.size} of {totalFiles} {isMobile ? '' : 'files'} selected
      </span>
      <div className={`flex ${isMobile ? 'gap-1' : 'gap-2'}`}>
        <button
          onClick={onSelectAll}
          className={`text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 ${isMobile ? 'text-xs' : 'text-xs'}`}
        >
          {isMobile ? 'All' : 'Select All'}
        </button>
        <span className="text-gray-300 dark:text-gray-600">|</span>
        <button
          onClick={onDeselectAll}
          className={`text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 ${isMobile ? 'text-xs' : 'text-xs'}`}
        >
          {isMobile ? 'None' : 'Deselect All'}
        </button>
      </div>
    </div>
  );
}

export default GitFileSelectionControls;