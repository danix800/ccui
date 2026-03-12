import { GitBranch, ChevronDown, Check, Plus } from 'lucide-react';
import React, { forwardRef } from 'react';

interface RemoteStatus {
  hasRemote?: boolean;
  ahead?: number;
  behind?: number;
  isUpToDate?: boolean;
}

interface BranchSelectorProps {
  currentBranch: string;
  branches: string[];
  remoteStatus: RemoteStatus | null;
  showDropdown: boolean;
  isMobile?: boolean;
  onToggleDropdown: () => void;
  onSwitchBranch: (branch: string) => void;
  onCreateNewBranch: () => void;
}

/**
 * BranchSelector Component
 * Displays current branch with remote status and dropdown for branch switching
 */
const BranchSelector = forwardRef<HTMLDivElement, BranchSelectorProps>(
  (
    {
      currentBranch,
      branches,
      remoteStatus,
      showDropdown,
      isMobile,
      onToggleDropdown,
      onSwitchBranch,
      onCreateNewBranch,
    },
    ref
  ) => {
    return (
      <div className="relative" ref={ref}>
        <button
          onClick={onToggleDropdown}
          className={`flex items-center hover:bg-gray-100 dark:hover:bg-gray-800 rounded-md transition-colors ${isMobile ? 'space-x-1 px-2 py-1' : 'space-x-2 px-3 py-1.5'}`}
        >
          <GitBranch
            className={`text-gray-600 dark:text-gray-400 ${isMobile ? 'w-3 h-3' : 'w-4 h-4'}`}
          />
          <div className="flex items-center gap-1">
            <span className={`font-medium ${isMobile ? 'text-xs' : 'text-sm'}`}>
              {currentBranch}
            </span>
            {/* Remote status indicators */}
            {remoteStatus?.hasRemote && (
              <div className="flex items-center gap-1 text-xs">
                {remoteStatus.ahead !== undefined && remoteStatus.ahead > 0 && (
                  <span
                    className="text-green-600 dark:text-green-400"
                    title={`${remoteStatus.ahead} commit${remoteStatus.ahead !== 1 ? 's' : ''} ahead`}
                  >
                    ↑{remoteStatus.ahead}
                  </span>
                )}
                {remoteStatus.behind !== undefined && remoteStatus.behind > 0 && (
                  <span
                    className="text-blue-600 dark:text-blue-400"
                    title={`${remoteStatus.behind} commit${remoteStatus.behind !== 1 ? 's' : ''} behind`}
                  >
                    ↓{remoteStatus.behind}
                  </span>
                )}
                {remoteStatus.isUpToDate && (
                  <span className="text-gray-500 dark:text-gray-400" title="Up to date with remote">
                    ✓
                  </span>
                )}
              </div>
            )}
          </div>
          <ChevronDown
            className={`w-3 h-3 text-gray-500 transition-transform ${showDropdown ? 'rotate-180' : ''}`}
          />
        </button>

        {/* Branch Dropdown */}
        {showDropdown && (
          <div className="absolute top-full left-0 mt-1 w-64 bg-white dark:bg-gray-800 rounded-lg shadow-lg border border-gray-200 dark:border-gray-700 z-50">
            <div className="py-1 max-h-64 overflow-y-auto">
              {branches.map((branch: string, index: number) => (
                <button
                  key={`${branch}-${index}`}
                  onClick={() => onSwitchBranch(branch)}
                  className={`w-full text-left px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-700 ${
                    branch === currentBranch
                      ? 'bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100'
                      : 'text-gray-700 dark:text-gray-300'
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    {branch === currentBranch && (
                      <Check className="w-3 h-3 text-green-600 dark:text-green-400" />
                    )}
                    <span className={branch === currentBranch ? 'font-medium' : ''}>{branch}</span>
                  </div>
                </button>
              ))}
            </div>
            <div className="border-t border-gray-200 dark:border-gray-700 py-1">
              <button
                onClick={onCreateNewBranch}
                className="w-full text-left px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center space-x-2"
              >
                <Plus className="w-3 h-3" />
                <span>Create new branch</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }
);

BranchSelector.displayName = 'BranchSelector';

export default BranchSelector;
